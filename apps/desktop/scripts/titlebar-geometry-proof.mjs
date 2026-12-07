// REQ-DRIVE-HEADER-OVERFLOW-01: the shared title bar's real geometry in Chromium, on the Matrix
// playground (the real window on fixture data). Every screen's controls stay inside the window down
// to Electron's 400px minimum, nothing in the band overlaps, Drive's status never wraps, and Drive's
// recovery action (Try again / Resume) stays whole, uncovered and pointer-clickable.
//
// Serve apps/desktop with Vite (npx vite --port 5199), then:
//   node scripts/titlebar-geometry-proof.mjs [base-url] [chromium-executable] [--quick | --sweep]
// Default: 400px on every screen, 650px on Drive's recovery states in 5 locales, and 760/960/1440/1920
// in 5 locales. --quick: en and ja only. --sweep: every screen at every 10px from 400 to 1000 (en),
// and every 40px in the other locales, for containment and overlap between the compaction steps.
// --widths=400,530,650,900,1200: every screen at those widths (en), plus Drive's recovery states in all
// five locales at each. --lanes=N: parallel pages (default 4; 1 on a busy machine).
// Exits non-zero on any failure and prints one line per failing case (every case without --sweep).
/* global document, getComputedStyle, window -- `measure` runs in the page. */
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const quick = args.includes('--quick')
const sweep = args.includes('--sweep')
const option = key => args.find(arg => arg.startsWith(`--${key}=`))?.split('=')[1]
const widthsOption = option('widths')?.split(',').map(Number).filter(Boolean)
const lanes = Math.max(1, Number(option('lanes')) || 4)
const [base = 'http://127.0.0.1:5199', executablePath] = args.filter(arg => !arg.startsWith('--'))

const LOCALES = ['en', 'vi', 'ja', 'zh', 'zh-hant']

const SCREENS = {
  'drive-ready-skipped': { query: 'scenario=chat&drive=ready&driveFacts=skipped', nav: 'drive' },
  'drive-syncing': { query: 'scenario=chat&drive=syncing&driveFacts=skipped', nav: 'drive' },
  'drive-paused': { query: 'scenario=chat&drive=paused&driveFacts=skipped', nav: 'drive', recovery: true },
  'drive-error-local': { query: 'scenario=chat&drive=error&driveLocal&driveFacts=skipped', nav: 'drive', recovery: true },
  'drive-reauth-local': { query: 'scenario=chat&drive=reauthenticate&driveLocal&driveFacts=skipped', nav: 'drive', recovery: true },
  'drive-ready-local': { query: 'scenario=chat&drive=ready&driveLocal', nav: 'drive' },
  chats: { query: 'scenario=chat' },
  'chats-group': { query: 'scenario=chat-group' },
  'chats-search-open': { query: 'scenario=chat', search: true },
  'team-space': { query: 'scenario=team-space-threads' },
  'team-space-search-open': { query: 'scenario=team-space-threads', search: true },
  'work-roster': { query: 'scenario=chat&work=ready&workSidebar=280&workRightPanel=open&workMode=work', nav: 'work' },
  'work-protons': { query: 'scenario=chat&work=protons', nav: 'work' },
  store: { query: 'scenario=chat', nav: 'discover' }
}

const DRIVE_RECOVERY = Object.keys(SCREENS).filter(name => SCREENS[name].recovery || name === 'drive-ready-local' || name === 'drive-ready-skipped')

/** Runs in the page: the visible title bar's geometry and every rule this change promises. */
function measure({ checkClip }) {
  const visible = el => {
    const r = el.getBoundingClientRect()
    const cs = getComputedStyle(el)

    return r.width > 0.5 && r.height > 0.5 && cs.visibility !== 'hidden' && cs.display !== 'none'
  }

  const header = [...document.querySelectorAll('[data-atum-main-header]')].find(visible)

  if (!header) {
    return { failures: ['no visible title bar'] }
  }

  const hr = header.getBoundingClientRect()
  const end = header.querySelector('[data-atum-main-header-end]')
  const title = header.querySelector('[data-atum-main-header-title]')
  const lead = header.querySelector('[data-atum-main-header-lead]')
  const failures = []
  const box = r => ({ l: Math.round(r.left * 10) / 10, r: Math.round(r.right * 10) / 10 })
  const name = el => el.getAttribute('aria-label') || (el.textContent || '').trim().slice(0, 24) || el.tagName.toLowerCase()

  const clipRect = el => {
    let r = el.getBoundingClientRect()
    let rect = { left: r.left, right: r.right, top: r.top, bottom: r.bottom }

    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      const cs = getComputedStyle(a)

      if (cs.overflowX !== 'visible') {
        const ar = a.getBoundingClientRect()
        const margin = cs.overflowX === 'clip' ? parseFloat(cs.overflowClipMargin) || 0 : 0
        rect = {
          left: Math.max(rect.left, ar.left - margin),
          right: Math.min(rect.right, ar.right + margin),
          top: rect.top,
          bottom: rect.bottom
        }
      }
    }

    return rect
  }

  const overlap = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left)

  const controls = end
    ? [...end.querySelectorAll('button, select, input, [role="group"], a[href]')].filter(visible)
    : []

  for (const control of controls) {
    const r = control.getBoundingClientRect()

    if (r.left < -0.5 || r.right > window.innerWidth + 0.5) {
      failures.push(`control "${name(control)}" outside the window [${box(r).l}..${box(r).r}] of ${window.innerWidth}`)
    }
  }

  // Everything drawn at the start of the band: its visible (clipped) box must not reach a control.
  const starters = [lead, title]
    .filter(Boolean)
    .flatMap(group => [...group.querySelectorAll('button, h1, p, span, svg, select, img')])
    .filter(visible)

  for (const el of starters) {
    const v = clipRect(el)

    if (v.right - v.left <= 0.5) {
      continue
    }

    for (const control of controls) {
      const c = control.getBoundingClientRect()

      if (overlap(v, c) > 0.5) {
        failures.push(`"${name(el)}" [${box(v).l}..${box(v).r}] overlaps control "${name(control)}" [${box(c).l}..${box(c).r}]`)
      }
    }
  }

  if (lead && title) {
    const lr = lead.getBoundingClientRect()
    const tr = title.getBoundingClientRect()

    if (lr.right > tr.left + 0.5) {
      failures.push(`leading cluster [..${box(lr).r}] runs into the title [${box(tr).l}..]`)
    }
  }

  // Nothing in the band wraps or grows past it vertically.
  for (const el of [...header.querySelectorAll('*')].filter(visible)) {
    const r = el.getBoundingClientRect()

    if (r.top < hr.top - 1 || r.bottom > hr.bottom + 1) {
      failures.push(`"${name(el)}" leaves the band vertically (${Math.round(r.top)}..${Math.round(r.bottom)} vs ${Math.round(hr.top)}..${Math.round(hr.bottom)})`)
      break
    }
  }

  const status = header.querySelector('[data-matrix-drive-sync-status]')

  if (status && visible(status) && status.getClientRects().length > 1) {
    failures.push('Drive status wraps')
  }

  if (status) {
    const line = parseFloat(getComputedStyle(status).lineHeight) || 20
    const text = status.querySelector('.truncate')

    if (text && text.getBoundingClientRect().height > line * 1.5) {
      failures.push(`Drive status text is ${Math.round(text.getBoundingClientRect().height)}px tall (wrapped)`)
    }
  }

  // ≥ 760px: nothing at the start is cut by its group's clip (ellipsis truncation is fine).
  if (checkClip && title) {
    const tr = title.getBoundingClientRect()

    for (const el of [...title.querySelectorAll('button, h1, p, svg, img')].filter(visible)) {
      const r = el.getBoundingClientRect()

      if (r.right > tr.right + 0.5 || r.left < tr.left - 8.5) {
        failures.push(`"${name(el)}" clipped by the title group [${box(r).l}..${box(r).r}] vs [${box(tr).l}..${box(tr).r}]`)
      }
    }
  }

  const recovery = header.querySelector('[data-matrix-drive-recovery]')
  let recoveryBox

  if (recovery) {
    const r = recovery.getBoundingClientRect()
    const v = clipRect(recovery)
    recoveryBox = { ...box(r), label: name(recovery) }

    if (v.right - v.left < r.width - 0.5) {
      failures.push(`recovery "${name(recovery)}" clipped: visible ${Math.round(v.right - v.left)} of ${Math.round(r.width)}px`)
    }

    for (const control of controls) {
      const c = control.getBoundingClientRect()

      if (overlap(r, c) > 0) {
        failures.push(`recovery "${name(recovery)}" under control "${name(control)}"`)
      }
    }

    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)

    if (!hit || !recovery.contains(hit)) {
      failures.push(`recovery "${name(recovery)}" centre hits ${hit ? name(hit) : 'nothing'}`)
    }
  }

  const more = controls.find(control => /More Drive actions/.test(control.getAttribute('aria-label') ?? ''))
  const truncated = status ? [...status.querySelectorAll('.truncate')].some(el => el.scrollWidth > el.clientWidth + 0.5) : false

  return {
    failures,
    header: box(hr),
    end: end ? box(end.getBoundingClientRect()) : undefined,
    controls: controls.filter(c => c.tagName === 'BUTTON' || c.tagName === 'SELECT').map(c => `${name(c)}@${box(c.getBoundingClientRect()).l}..${box(c.getBoundingClientRect()).r}`),
    more: more ? box(more.getBoundingClientRect()) : undefined,
    recovery: recoveryBox,
    statusTruncated: truncated
  }
}

const browser = await chromium.launch({ headless: true, executablePath: executablePath || process.env.CHROMIUM || undefined })
const results = []

async function run(page, screen, width, locale) {
  const spec = SCREENS[screen]
  await page.setViewportSize({ width, height: 720 })
  await page.goto(`${base}/matrix-playground.html?${spec.query}&lang=${locale}&evidence=1`)
  await page.addStyleTag({ content: '[data-matrix-playground]{display:none!important}' })

  if (spec.nav) {
    const target = page.locator(`[data-atum-nav-${spec.nav}]`).first()
    await target.waitFor({ timeout: 60_000 })
    await target.click({ force: true })
  } else {
    await page.locator('[data-atum-main-header]').first().waitFor({ timeout: 60_000 })
  }

  if (spec.nav === 'drive') {
    await page.locator('[data-matrix-drive-phase="files"]').first().waitFor({ timeout: 30_000 })
  }

  if (spec.search) {
    await page.locator('[data-atum-main-header] [data-matrix-chat-search] button').first().click()
  }

  await page.waitForTimeout(500)
  const result = await page.evaluate(measure, { checkClip: width >= 760 && !spec.search })

  // Playwright's own actionability check (visible, stable, enabled, receives the pointer).
  if (result.recovery) {
    try {
      await page.locator('[data-atum-main-header] [data-matrix-drive-recovery]').first().click({ trial: true, timeout: 3_000 })
      result.recoveryClickable = true
    } catch (error) {
      result.recoveryClickable = false
      result.failures.push(`recovery not pointer-clickable: ${String(error.message).split('\n')[0]}`)
    }
  }

  // The compact View menu opens and offers the four views (and grouping, where it applies).
  if (screen === 'drive-ready-skipped' && width === 400 && locale === 'en') {
    const menu = page.locator('[data-atum-main-header] [data-matrix-drive-view-menu]')

    if (await menu.isVisible()) {
      await menu.click()
      const items = await page.getByRole('menuitemradio').allTextContents()
      result.viewMenu = items
      if (items.length < 4) {
        result.failures.push(`compact View menu offers ${items.length} choices`)
      }
      await page.keyboard.press('Escape')
    } else {
      result.failures.push('compact View menu not shown at 400px')
    }
  }

  return result
}

/** One case, retried once when the harness (not the layout) failed: a slow load or a lost page. */
async function runCase(page, screen, width, locale) {
  let result

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      result = await run(page, screen, width, locale)

      if (!(result.failures.length === 1 && result.failures[0] === 'no visible title bar')) {
        break
      }
    } catch (error) {
      result = { failures: [`harness: ${String(error.message).split('\n')[0]}`] }
    }
  }

  results.push({ screen, width, locale, ...result })
  const tag = result.failures.length ? 'FAIL' : 'ok  '
  const extra = [
    result.more && `more=${result.more.l}..${result.more.r}`,
    result.recovery && `recovery(${result.recovery.label})=${result.recovery.l}..${result.recovery.r} clickable=${result.recoveryClickable}`,
    result.end && `end=${result.end.l}..${result.end.r}`,
    result.viewMenu && `viewMenu=${result.viewMenu.join('|')}`,
    result.statusTruncated && 'status-ellipsis'
  ].filter(Boolean).join(' ')
  if (sweep && !result.failures.length) {
    return
  }

  console.log(`${tag} ${String(width).padStart(4)} ${locale.padEnd(7)} ${screen.padEnd(24)} ${extra}${result.failures.length ? `\n     ${result.failures.join('\n     ')}` : ''}`)
}

const plan = []

if (widthsOption) {
  for (const width of widthsOption) {
    for (const screen of Object.keys(SCREENS)) {
      plan.push([screen, width, 'en'])
    }

    for (const screen of DRIVE_RECOVERY) {
      for (const locale of LOCALES.slice(1)) {
        plan.push([screen, width, locale])
      }
    }
  }
} else if (sweep) {
  for (const locale of LOCALES) {
    for (let width = 400; width <= 1000; width += locale === 'en' ? 10 : 40) {
      for (const screen of Object.keys(SCREENS)) {
        plan.push([screen, width, locale])
      }
    }
  }
} else {
  plan.push(...defaultPlan())
}

function defaultPlan() {
  const cases = []

  for (const screen of Object.keys(SCREENS)) {
    cases.push([screen, 400, 'en'])
  }

  for (const screen of DRIVE_RECOVERY) {
    for (const locale of quick ? ['en'] : LOCALES) {
      cases.push([screen, 650, locale])
    }
  }

  for (const width of [760, 960, 1440, 1920]) {
    for (const locale of quick ? ['en', 'ja'] : LOCALES) {
      for (const screen of Object.keys(SCREENS)) {
        if (!SCREENS[screen].search) {
          cases.push([screen, width, locale])
        }
      }
    }
  }

  return cases
}

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } })
  await context.route('**/@id/__vite-browser-external:node:net', route =>
    route.fulfill({ contentType: 'text/javascript', body: 'export default { isIP: () => 0 }' })
  )
  const queue = [...plan]
  await Promise.all(
    Array.from({ length: lanes }, async () => {
      const page = await context.newPage()
      for (let next = queue.shift(); next; next = queue.shift()) {
        await runCase(page, ...next)
      }
    })
  )
} finally {
  await browser.close()
}

const failed = results.filter(result => result.failures.length)
console.log(`\n${results.length - failed.length}/${results.length} cases pass`)

if (failed.length) {
  process.exitCode = 1
}
