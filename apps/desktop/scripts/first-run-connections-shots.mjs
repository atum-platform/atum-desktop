// First-run Connections block: light and dark playground screenshots of the first chat's plan step, AI-plan opt-in and Google step.
// node scripts/first-run-connections-shots.mjs http://127.0.0.1:5197 <output-directory> [chromium-executable]
// Fixture bridges answer every consent; a request that leaves the page's own origin is aborted and fails the run.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'

import { chromium } from 'playwright'

import { ACCOUNT_CONNECTIONS_FIXTURE } from '../shared/account-connections.ts'
import { matrixGoogleBoundaryText } from '../shared/matrix-google-boundary-copy.ts'
import { firstRunGreetingSeed, isFirstRunGreetingSeed } from '../shared/matrix-first-run-greeting.ts'
import { connectionsCopy } from '../src/app/connections/copy.ts'
import { firstRunConnectionsCopy } from '../src/app/connections/first-run-copy.ts'

const base = process.argv[2] ?? 'http://127.0.0.1:5197'
const out = process.argv[3] ?? 'first-run-shots'
await mkdir(out, { recursive: true })

// What the person is asked to allow, word for word: a consent that changes its scope has to change this too.
const CONSENT = {
  en: {
    title: plans => `Let Atum and your routines use ${plans}?`,
    body: 'This stays on for your whole account: every AI plan you connect, on all your Macs, scheduled routines included, until you turn it off in Settings › Connections.',
    allow: 'Allow',
    allowed: 'Allowed. Your assistants and routines can use your AI plans now.'
  },
  vi: {
    title: plans => `Cho Atum và tác vụ định kỳ dùng ${plans} của bạn?`,
    body: 'Lựa chọn này áp dụng cho cả tài khoản: mọi gói AI bạn kết nối, trên tất cả máy Mac, kể cả tác vụ định kỳ, cho đến khi bạn tắt trong Cài đặt › Kết nối.',
    allow: 'Cho phép',
    allowed: 'Đã cho phép. Trợ lý và tác vụ định kỳ giờ dùng được gói AI của bạn.'
  }
}

const NARROW = { width: 1180, height: 610 }
// The smallest product window (electron/atum-window-mode.ts).
const MINIMUM = { width: 400, height: 620 }

// `plans`: the plan lines, in order. `step`: what the plan step offers with no plan ready.
// `consent`: the account's AI-plan choice, 'on' or 'off' (turned off earlier), 'none' without a plan to ask about, else the plans the
// opt-in names on an untouched account. `auto`: the plan picked for the assistant, which only an account that is 'on' gets.
// `refuse`: Not now on both questions, in this order.
// `google`: 'read-only' (services ticked first), 'legacy' (one broad sign-in) or already connected when absent.
const shots = [
  { name: 'r2-02-one-plan', firstRun: 'one', plans: ['claude'], consent: 'Claude' },
  { name: 'r2-02-one-plan-vi', firstRun: 'one', plans: ['claude'], consent: 'Claude', lang: 'vi' },
  { name: 'r2-02-chatgpt', firstRun: 'connected', plans: ['codex'], auto: 'codex', consent: 'on' },
  { name: 'r2-03-several-plans', firstRun: 'several', plans: ['codex', 'claude'], consent: 'ChatGPT and Claude' },
  { name: 'r2-03-several-plans-vi', firstRun: 'several', plans: ['codex', 'claude'], consent: 'ChatGPT và Claude', lang: 'vi' },
  { name: 'plans-turned-off', firstRun: 'several', plans: ['codex', 'claude'], consent: 'off' },
  { name: 'r2-03-remote', firstRun: 'remote', plans: ['claude'], remote: true, consent: 'on' },
  { name: 'r2-08-free-only', firstRun: 'free', plans: ['codex'], consent: 'on' },
  { name: 'welcome-automatic-off', firstRun: 'one', plans: ['claude'], automaticOff: true, consent: 'on' },
  { name: 'r2-04-none', firstRun: 'none', plans: [], step: 'connect', consent: 'none' },
  { name: 'r2-04-unread', firstRun: 'none', plans: [], step: 'unread', consent: 'none' },
  { name: 'r2-05-signing-in', firstRun: 'none', plans: [], step: 'signing', signing: 'codex', consent: 'none' },
  { name: 'work-off', firstRun: 'none', work: 'off', plans: [], step: 'blocked', consent: 'none' },
  { name: 'work-off-vi', firstRun: 'none', work: 'off', plans: [], step: 'blocked', consent: 'none', lang: 'vi' },
  { name: 'welcome-without-work', firstRun: 'none', work: '', plans: [], google: 'read-only', services: ['gmail'] },
  { name: 'welcome-without-work-vi', firstRun: 'none', work: '', plans: [], google: 'read-only', services: ['gmail'], lang: 'vi' },
  { name: 'r2-google-account', firstRun: 'none', plans: [], step: 'connect', consent: 'none', google: 'legacy' },
  { name: 'google-partial', firstRun: 'one', plans: ['claude'], consent: 'Claude', google: 'read-only', services: ['gmail', 'calendar'] },
  { name: 'google-partial-vi', firstRun: 'one', plans: ['claude'], consent: 'Claude', google: 'read-only', services: ['gmail', 'calendar'], lang: 'vi' },
  { name: 'google-not-now', firstRun: 'one', plans: ['claude'], consent: 'on', auto: 'claude', google: 'read-only', services: [] },
  { name: 'refused-plans-first', firstRun: 'one', plans: ['claude'], consent: 'Claude', google: 'read-only', services: [], refuse: ['plans', 'google'] },
  { name: 'refused-google-first', firstRun: 'one', plans: ['claude'], consent: 'Claude', google: 'read-only', services: [], refuse: ['google', 'plans'] },
  { name: 'narrow-chat', firstRun: 'several', plans: ['codex', 'claude'], consent: 'ChatGPT and Claude', google: 'read-only', services: ['drive'], viewport: NARROW },
  { name: 'narrow-chat-vi', firstRun: 'several', plans: ['codex', 'claude'], consent: 'ChatGPT và Claude', google: 'read-only', services: ['drive'], viewport: NARROW, lang: 'vi' },
  { name: 'minimum-window', firstRun: 'several', plans: ['codex', 'claude'], consent: 'ChatGPT and Claude', google: 'read-only', services: ['drive'], viewport: MINIMUM },
  { name: 'minimum-window-vi', firstRun: 'several', plans: ['codex', 'claude'], consent: 'ChatGPT và Claude', google: 'read-only', services: ['drive'], viewport: MINIMUM, lang: 'vi' }
]

/**
 * The account answers the playground does not have: an untouched (or decided) AI-plan consent, an account read with no plan,
 * and a disconnected Google account, read-only or broad. Runs in the page, before the playground's own bridges are set.
 */
function installAccount({ consent, google, noPlans }) {
  const calls = { consent: [], google: [], legacyGoogle: 0 }
  const allowed = { state: 'on', alsoWhenScheduled: true, revision: 1, grantedAt: 3, pausedPlans: [] }
  let record = consent === 'on' ? allowed
    : consent === 'off' ? { state: 'off', alsoWhenScheduled: false, revision: 2, grantedAt: 3, revokedAt: 4, pausedPlans: [] }
      : { state: 'off', alsoWhenScheduled: false, revision: 0, pausedPlans: [] }
  let account = { accountState: 'disconnected', accountRevision: 4 }
  const readOnly = google === 'read-only'
  const status = () => ({ status: {
    available: true, sources: [], ...(readOnly ? { accountProfile: 'atum.google-connection/3', accountReadOnlyConnectEnabled: true } : {}), ...account
  } })
  let bridge
  window.firstRunProof = {
    calls,
    /** Google's own page finished in the browser: the account now holds only these services, and the person comes back to Atum. */
    returnFromGoogle(services) {
      const access = service => services.includes(service) ? 'granted' : 'not_granted'
      account = {
        accountState: 'ready', accountRevision: 5, ...(readOnly ? { accountAccessMode: 'read_only' } : {}),
        accountCapabilities: { gmail: access('gmail'), calendar: access('calendar'), drive: access('drive') }
      }
      window.dispatchEvent(new Event('blur'))
      window.dispatchEvent(new Event('focus'))
    }
  }
  Object.defineProperty(window, 'atumMatrix', {
    configurable: true,
    get: () => bridge,
    set: value => {
      if (value.work && consent) {
        value.work = {
          ...value.work,
          ...(noPlans ? { readConnections: async () => noPlans } : {}),
          readAccountConsent: async () => record,
          setAccountConsent: async input => {
            calls.consent.push(input)
            record = allowed

            return record
          }
        }
      }
      if (google) {
        const googleConnections = {
          status: async () => status(),
          connect: async () => { calls.legacyGoogle += 1; return readOnly ? { status: null, error: 'unavailable' } : status() },
          connectReadOnly: async input => { calls.google.push(input); return status() },
          disconnect: async () => status(),
          setSourcePreferences: async () => status()
        }
        // The agent's own source reads trail the account, which alone confirms a grant here; the playground's always read ready.
        const sources = value.agentSources
        const disconnected = async view => {
          const { sources: rows, ...rest } = await view

          return { ...rest, sources: rows.map(row => row.optOutGate === 'google' ? { ...row, status: 'not_connected', availability: 'not_configured' } : row) }
        }
        value.agentSources = { ...sources, read: () => disconnected(sources.read()), set: (...args) => disconnected(sources.set(...args)) }
        // The playground lays its own Google bridge over this one after the first write.
        Object.defineProperty(value, 'googleConnections', { configurable: true, enumerable: true, get: () => googleConnections, set: () => {} })
      }
      bridge = value
    }
  })
}

/**
 * The card opens at its first line, as the person finds it: nothing here scrolls it first. Its scroll area ends above the
 * composer, so no line shows around or below the box, and a control reached by keyboard is on screen with nothing over it.
 */
async function assertOpensAndFocuses(page, block, name) {
  await page.evaluate(() => document.fonts.ready)
  const opened = await block.evaluate(section => {
    const viewport = section.closest('[data-slot="aui_thread-viewport"]')
    const dock = document.querySelector('[data-matrix-composer-dock]')

    return {
      scrollTop: viewport.scrollTop,
      behindComposer: Math.max(0, Math.round(viewport.getBoundingClientRect().bottom - dock.getBoundingClientRect().top))
    }
  })
  assert.deepEqual(opened, { scrollTop: 0, behindComposer: 0 }, `${name} opened`)
  const hidden = await block.evaluate(section => [...section.querySelectorAll('button, [role="checkbox"]')].filter(control => {
    if (control.disabled) {return false}
    control.focus()
    const box = control.getBoundingClientRect()
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
    const viewport = section.closest('[data-slot="aui_thread-viewport"]').getBoundingClientRect()

    // Scroll positions are whole pixels, so a control brought to the edge may miss it by a fraction.
    return !control.contains(hit) || box.top < viewport.top - 1 || box.bottom > viewport.bottom + 1
  }).map(control => (control.closest('label') ?? control).textContent))
  assert.deepEqual(hidden, [], `${name} focused`)
  await page.evaluate(() => document.activeElement?.blur())
}

/** Nothing in the block is cut off or scrolls the chat sideways, and at the end of the chat all of it is above the composer floating there. */
async function assertFits(block, name) {
  const layout = await block.evaluate(async section => {
    await document.fonts.ready
    const viewport = section.closest('[data-slot="aui_thread-viewport"]')
    const dock = document.querySelector('[data-matrix-composer-dock]')
    viewport.scrollTop = viewport.scrollHeight
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const bounds = viewport.getBoundingClientRect()
    const box = section.getBoundingClientRect()

    return {
      horizontalOverflow: viewport.scrollWidth > viewport.clientWidth || section.scrollWidth > section.clientWidth,
      clipped: [...section.querySelectorAll('button, [role="checkbox"], label, p, span')].filter(node => {
        const rect = node.getBoundingClientRect()

        return rect.width > 1 && (rect.left < bounds.left || rect.right > bounds.right)
      }).map(node => node.textContent),
      underComposer: Math.max(0, Math.round(box.bottom - dock.getBoundingClientRect().top))
    }
  })
  assert.deepEqual(layout, { horizontalOverflow: false, clipped: [], underComposer: 0 }, name)
}

async function assertPlans(block, shot, words, plansCopy) {
  const lines = block.locator('[data-atum-first-run-plan]')
  assert.deepEqual(
    await lines.evaluateAll(nodes => nodes.map(node => [node.dataset.atumFirstRunPlan, node.textContent])),
    shot.plans.map(plan => [plan, `${plan === 'codex' ? 'ChatGPT' : 'Claude'} · ${shot.remote ? words.lastSeen('Mac mini') : plansCopy.readyHere}`]),
    shot.name
  )
  // However narrow the chat, a ready plan's tick stays on its label's line instead of taking one of its own.
  assert.deepEqual(await lines.evaluateAll(nodes => nodes.filter(node => {
    const [tick, label] = [...node.children].map(child => child.getBoundingClientRect())

    return tick.right > label.left || tick.top < label.top || tick.bottom > label.bottom
  }).map(node => node.textContent)), [], shot.name)
  // Exactly the one state the shot is about: a plan that is not known, not found, signing in or blocked never reads as another.
  assert.deepEqual({
    step: await block.locator('[data-atum-first-run-plans]').count(),
    connect: await block.getByRole('button', { name: words.ask.connectPlan }).count(),
    unread: await block.locator('[data-atum-first-run-plans]').getByRole('button', { name: words.tryAgain }).count(),
    signing: await block.getByText(plansCopy.progress.signingIn('codex'), { exact: true }).count(),
    blocked: await block.locator('[data-atum-first-run-work-blocked]').getByRole('button', { name: plansCopy.sheet.openDevices }).count()
  }, {
    step: shot.work === '' ? 0 : 1,
    connect: shot.step === 'connect' || shot.step === 'unread' ? 1 : 0,
    unread: shot.step === 'unread' ? 1 : 0,
    signing: shot.step === 'signing' ? 1 : 0,
    blocked: shot.step === 'blocked' ? 1 : 0
  }, shot.name)
}

const asksForPlans = shot => Boolean(shot.consent) && !['on', 'off', 'none'].includes(shot.consent)

/** The opt-in asks only an untouched account with a plan, says what it covers, and Allow writes once. */
async function allowPlans(page, block, shot) {
  const prompt = block.locator('[data-atum-first-run-ai-plans]')
  assert.equal(await prompt.count(), asksForPlans(shot) ? 1 : 0, shot.name)
  if (!asksForPlans(shot)) {return}

  const words = CONSENT[shot.lang ?? 'en']
  await prompt.getByText(words.title(shot.consent), { exact: true }).waitFor()
  await prompt.getByText(words.body, { exact: true }).waitFor()
  assert.deepEqual(await page.evaluate(() => window.firstRunProof.calls.consent), [], shot.name)
  await prompt.getByRole('button', { name: words.allow, exact: true }).click()
  await block.locator('[data-atum-first-run-ai-plans="confirmed"]').getByText(words.allowed, { exact: true }).waitFor()
  assert.deepEqual(await page.evaluate(() => window.firstRunProof.calls.consent), [{ alsoWhenScheduled: true, onlyIfUntouched: true }], shot.name)
  await assertAllowedPick(page, shot)
}

/**
 * Not now to both questions, in either order. Refusing Google takes the block out of the welcome card and draws it again under the
 * welcome message: neither question comes back there, or once the person writes, and nothing was allowed, asked or picked.
 */
async function refuseBoth(page, block, shot, words) {
  const prompt = block.locator('[data-atum-first-run-ai-plans]')
  const boxes = block.getByRole('checkbox')
  const settled = async stage => {
    await block.locator('[data-atum-first-run-plan]').first().waitFor()
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    assert.deepEqual({ plans: await prompt.count(), google: await boxes.count() }, { plans: 0, google: 0 }, `${shot.name} ${stage}`)
  }
  for (const question of shot.refuse) {
    const asked = question === 'plans' ? prompt : block.locator('[data-atum-first-run-ask]')
    await asked.getByRole('button', { name: words.ask.notNow, exact: true }).click()
    await (question === 'plans' ? prompt : boxes.first()).waitFor({ state: 'detached' })
  }
  assert.equal(await page.locator('[data-matrix-first-run]').count(), 0, shot.name)
  await settled('refused')
  await page.evaluate(async () => {
    const { roomId } = await window.atumMatrix.snapshot()
    await window.atumMatrix.command({ kind: 'send', roomId, body: 'Hello' })
  })
  await page.locator('[data-slot="aui_thread-viewport"]').getByText('Hello', { exact: true }).waitFor()
  await settled('after a message')
  assert.deepEqual(await page.evaluate(() => window.firstRunProof.calls), { consent: [], google: [], legacyGoogle: 0 }, shot.name)
  assert.equal(await page.evaluate(async () => (await window.atumMatrix.work.readAgentPlans('agent-atum')).selection), null, shot.name)
}

/** Allowing the plans picks the best one, once: the selection is there without a restart, and still its first revision later on. */
async function assertAllowedPick(page, shot) {
  // Polled here: `waitForFunction` takes the promise of an async check for a yes and does not wait at all.
  await page.evaluate(async () => {
    const until = performance.now() + 10_000
    while (!(await window.atumMatrix.work.readAgentPlans('agent-atum')).selection && performance.now() < until) {
      await new Promise(resolve => setTimeout(resolve, 20))
    }
  })
  assert.deepEqual(
    await page.evaluate(async () => (await window.atumMatrix.work.readAgentPlans('agent-atum')).selection),
    { provider: 'atum-work', plan: 'claude', model: 'claude-sonnet-5-5', revision: 1 },
    shot.name
  )
}

/** Read-only Google: nothing is ticked for the person, only what they ticked is asked for, and only what came back reads as shared. */
async function connectReadOnly(page, block, shot, words, text) {
  const services = [['gmail', 'services.email'], ['calendar', 'services.calendar'], ['drive', 'services.drive']]
  const label = key => text(`googleBoundary.${key}`)
  const boxes = block.getByRole('checkbox')
  const go = block.getByRole('button', { name: label('readOnly.continue') })
  assert.deepEqual(await boxes.evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-checked'))), ['false', 'false', 'false'], shot.name)
  assert.equal(await go.isDisabled(), true, shot.name)
  await block.getByText(label('readOnly.selectOne'), { exact: true }).waitFor()
  await block.getByText(label('disclosureWarning'), { exact: true }).waitFor()

  if (!shot.services.length) {
    await block.locator('[data-atum-first-run-ask]').getByRole('button', { name: words.ask.notNow }).click()
    await go.waitFor({ state: 'detached' })
    assert.deepEqual(await page.evaluate(() => window.firstRunProof.calls.google), [], shot.name)

    return
  }

  for (const [service, key] of services) {
    if (shot.services.includes(service)) {await block.getByRole('checkbox', { name: label(key) }).click()}
  }
  await go.click()
  const waiting = block.getByRole('button', { name: words.finishInBrowser })
  await waiting.waitFor()
  assert.equal(await waiting.isDisabled(), true, shot.name)
  assert.equal(await block.locator('[data-atum-first-run-summary]').count(), 0, shot.name)
  const { google, legacyGoogle } = await page.evaluate(() => window.firstRunProof.calls)
  assert.deepEqual({ google, legacyGoogle }, { google: [{ services: shot.services, expectedRevision: 4 }], legacyGoogle: 0 }, shot.name)

  await page.evaluate(granted => window.firstRunProof.returnFromGoogle(granted), shot.services)
  const names = wanted => services.filter(([service]) => shot.services.includes(service) === wanted).map(([, key]) => label(key)).join(', ')
  await block.locator('[data-atum-first-run-summary]').getByText(`Google · ${words.connected}`, { exact: true }).waitFor()
  await block.getByText([
    text('googleBoundary.readOnly.verified', { services: names(true) }), text('googleBoundary.notShared', { services: names(false) })
  ].join(' · '), { exact: true }).waitFor()
}

/** Broad Google: what it grants is said above the one button that opens it, and it opens once. */
async function connectLegacy(page, block, shot, words, text) {
  await block.locator('[data-matrix-google-legacy-note]').getByText(text('googleBoundary.legacyFull.note'), { exact: true }).waitFor()
  assert.equal(await block.getByRole('checkbox').count(), 0, shot.name)
  await block.getByRole('button', { name: words.ask.connectGoogle }).click()
  await block.getByRole('button', { name: words.finishInBrowser }).waitFor()
  assert.deepEqual(await page.evaluate(() => window.firstRunProof.calls), { consent: [], google: [], legacyGoogle: 1 }, shot.name)
  await page.evaluate(() => window.firstRunProof.returnFromGoogle(['gmail', 'calendar', 'drive']))
  await block.locator('[data-atum-first-run-summary]').getByText(`Google · ${words.connected}`, { exact: true }).waitFor()
  const services = ['email', 'calendar', 'drive'].map(kind => text(`googleBoundary.services.${kind}`)).join(', ')
  await block.getByText(text('googleBoundary.shared', { services }), { exact: true }).waitFor()
}

const entry = new URL('matrix-playground.html', base.replace(/\/?$/u, '/'))
const offline = entry.protocol === 'file:'
const browser = await chromium.launch({
  headless: true, executablePath: process.argv[4] || undefined, args: offline ? ['--allow-file-access-from-files'] : []
})
const errors = []

try {
  for (const colorScheme of ['light', 'dark']) {
    for (const shot of shots) {
      const lang = shot.lang ?? 'en'
      const words = firstRunConnectionsCopy(lang)
      const text = (key, values) => matrixGoogleBoundaryText(lang, key, values)
      // Each shot is a first signup with fresh storage, including the automatic pick.
      const page = await browser.newPage({ viewport: shot.viewport ?? { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme })
      await page.route(url => /^https?:$/u.test(url.protocol) && (offline || url.origin !== entry.origin), route => {
        errors.push(`${shot.name} ${colorScheme}: left the page for ${new URL(route.request().url()).origin}`)

        return route.abort()
      })
      page.on('popup', () => errors.push(`${shot.name} ${colorScheme}: opened a window`))
      page.on('pageerror', error => errors.push(`${shot.name} ${colorScheme}: ${error.message}`))
      const url = new URL(entry)
      url.search = new URLSearchParams({
        scenario: 'first-run-chat', work: shot.work ?? 'ready', page: 'chat', theme: colorScheme,
        evidence: '1', firstRun: shot.firstRun, lang, signing: shot.signing ?? ''
      }).toString()
      if (shot.work === '') {url.searchParams.delete('work')}
      if (shot.automaticOff) {
        await page.addInitScript(() => {
          localStorage.setItem('atum.first-run-auto.v1:@minh:atum.chat', JSON.stringify({ enabled: false, manual: [], auto: {} }))
        })
      }
      if (shot.google) {
        url.searchParams.set('firstRunSources', 'fresh')
        url.searchParams.set('google', 'account')
      }
      await page.addInitScript(installAccount, {
        consent: shot.consent, google: shot.google,
        noPlans: ['connect', 'signing'].includes(shot.step) && { ...ACCOUNT_CONNECTIONS_FIXTURE, connections: ACCOUNT_CONNECTIONS_FIXTURE.connections.filter(row => row.status === 'not_connected') }
      })
      await page.goto(url.href)
      const greeting = page.locator('[data-matrix-first-run-greeting="generated"]')
      await greeting.waitFor({ state: 'visible' })
      const snapshot = await page.evaluate(() => window.atumMatrix.snapshot())
      const seeds = snapshot.messages.filter(message => message.own && isFirstRunGreetingSeed(message.body))
      assert.equal(seeds.length, 1, shot.name)
      assert.equal(seeds[0].body, firstRunGreetingSeed(lang, snapshot.ownProfile?.displayName), shot.name)
      const primary = snapshot.agents.find(agent => agent.isDefault)
      assert.ok(primary?.userId, shot.name)
      assert.equal(snapshot.rooms.find(room => room.id === snapshot.roomId)?.agentPrincipal, primary.principal, shot.name)
      const replies = snapshot.messages.filter(message => message.sender === primary.userId && message.replyTo === seeds[0].id)
      assert.equal(replies.length, 1, shot.name)
      assert.equal((await greeting.innerText()).trim(), replies[0].body, shot.name)

      const block = page.locator('[data-atum-first-run-connections="ask"]')
      // The step under test has answered: the plan step, the opt-in's account read, then Google's.
      await block.locator({
        'read-only': '[role="checkbox"]', legacy: '[data-matrix-google-legacy-note]'
      }[shot.google] ?? '[data-atum-first-run-summary]').first().waitFor()
      if (asksForPlans(shot)) {await block.locator('[data-atum-first-run-ai-plans="asking"]').waitFor()}
      assert.equal(await block.count(), 1, shot.name)
      await assertPlans(block, shot, words, connectionsCopy(lang))
      assert.equal(await page.evaluate(() => Boolean(window.atumMatrix.work)), shot.work !== '', shot.name)
      // No plan is picked before the account allows it: an untouched or turned-off account keeps Atum's own model.
      const selected = shot.work === '' ? null : await page.evaluate(async () => (await window.atumMatrix.work.readAgentPlans('agent-atum')).selection)
      assert.deepEqual(selected, shot.auto ? {
        provider: 'atum-work', plan: shot.auto, model: shot.auto === 'codex' ? 'gpt-6.2-sol' : 'claude-sonnet-5-5', revision: 1
      } : null, shot.name)
      await assertOpensAndFocuses(page, block, shot.name)
      await assertFits(block, shot.name)

      await page.evaluate(async () => {
        await document.fonts.ready
        document.querySelectorAll('[data-slot="aui_thread-viewport"]').forEach(node => { node.scrollTop = 0 })
      })
      const file = path.join(out, `${shot.name}-${colorScheme}.png`)
      await page.screenshot({ path: file, animations: 'disabled' })
      await block.screenshot({ path: path.join(out, `${shot.name}-${colorScheme}-block.png`), animations: 'disabled' })

      if (shot.refuse) {
        await refuseBoth(page, block, shot, words)
      } else {
        await allowPlans(page, block, shot)
        if (shot.google === 'read-only') {await connectReadOnly(page, block, shot, words, text)}
      }
      if (shot.google === 'legacy') {await connectLegacy(page, block, shot, words, text)}
      await assertFits(block, `${shot.name} answered`)
      if (asksForPlans(shot) && !shot.refuse) {await assertAllowedPick(page, shot)}
      await block.locator('[data-atum-first-run-settings]').click({ trial: true })
      await block.screenshot({ path: path.join(out, `${shot.name}-${colorScheme}-answered-block.png`), animations: 'disabled' })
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
