import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'
import { ATUM_PANEL_GAP, ATUM_ROSTER_WIDTH } from '@/lib/atum-shell-geometry'
import { TEAM_SPACE_SIDEBAR_DEFAULT_WIDTH } from '@/matrix/team-space-sidebar'
import { TeamSpaceChannelOverview } from '@/matrix/team-space/channel-overview'
import { PinnedMessagesPanel } from '@/matrix/team-space/pinned-panel'
import type { CompanyChannelView } from '@/matrix/team-space/views'

import { shellRamps } from './kit-shell.test.helpers'
import { ATUM_RIGHT_CARD, ATUM_RIGHT_CARD_RESERVE, ATUM_RIGHT_CARD_RESERVE_END, ATUM_RIGHT_HOST } from './panel-layout'

/**
 * REQ-UNIFIED-PANEL-LAYOUT-01 (owner 2026-12-07): every screen follows Chats' panel layout — a left card, the
 * main card and a SEPARATE right card, 8 px of frame between each, 14 px round, each with its own edge.
 */

afterEach(cleanup)

const SRC = resolve(__dirname, '../..')
const styles = readFileSync(join(SRC, 'styles.css'), 'utf8')

/** The body of the first rule whose selector list is exactly `selector`. */
function rule(selector: string): string {
  const at = styles.indexOf(`${selector} {`)

  expect(at, selector).toBeGreaterThanOrEqual(0)

  return styles.slice(at, styles.indexOf('}', at))
}

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name)

    if (statSync(path).isDirectory()) {return sources(path)}

    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : []
  })
}

describe('standard panel layout: the stylesheet contract', () => {
  it('keeps one card geometry: 14 px panels, 8 px of frame between them', () => {
    // The values live in the Kit shell, shared with Atum Work (REQ-WORK-CHATS-UNIFIED-SHELL-01 S1).
    const { light } = shellRamps(styles)

    expect(light).toContain('--atum-r-panel: 14px;')
    expect(light).toContain('--atum-panel-gap: 8px;')
    expect(light).toContain('--atum-right-panel-w: clamp(16rem, 30vw, 26rem);')
    expect(styles).toContain('--atum-right-reserve-w: calc(var(--atum-right-panel-w) + var(--atum-panel-gap));')
    expect(ATUM_PANEL_GAP).toBe(8)
  })

  it('draws a right panel inside the main column as its own card, the main card’s ground and edge', () => {
    const card = rule('[data-atum-shell] [data-atum-right-card]')

    expect(card).toContain('width: var(--atum-right-panel-w);')
    expect(card).toContain('margin-inline: var(--atum-panel-gap) var(--atum-card-inset-right, 0px);')
    expect(card).toContain('border: 0;')
    expect(card).toContain('border-radius: var(--atum-r-panel);')
    expect(card).toContain('background: var(--atum-main-bg);')
    expect(card).toContain('box-shadow: var(--atum-main-edge);')
    expect(rule('html[data-atum-vibrancy] [data-atum-shell] [data-atum-right-card]')).toContain('var(--atum-main-tint)')
  })

  it('pulls the main card’s right edge in by the right card and the gap, so the frame shows between them', () => {
    expect(rule('[data-atum-main]:has([data-atum-right-card]:not([hidden]))')).toContain(
      '--atum-right-reserve: var(--atum-right-reserve-w);'
    )
    expect(rule('[data-atum-main]::before')).toContain(
      'inset: var(--atum-l-header) calc(var(--atum-panel-gap) + var(--atum-right-reserve, 0px)) var(--atum-panel-inset) 0;'
    )
    // The chat's own card beside the workspace split, and an app look's ground in it, honour the same reserve.
    expect(styles).toContain('inset: var(--atum-l-header) calc(var(--atum-card-inset-right) + var(--atum-right-reserve, 0px)) 0 0;')
    expect(readFileSync(join(SRC, 'matrix/look/look.css'), 'utf8')).toContain(
      'calc(var(--atum-card-inset-right, 0px) + var(--atum-right-reserve, 0px))'
    )
    expect(rule('[data-atum-shell] [data-atum-right-host]:has(> [data-atum-right-card]:not([hidden]))')).toContain(
      'padding-inline-end: var(--atum-right-reserve-w);'
    )
  })

  it('shows one right panel at a time: the neutral card steps aside for the workspace split', () => {
    expect(styles).toMatch(/\[data-atum-main\]:has\(\[data-atum-workspace\]\[data-atum-drawer='false'\]:not\(\[hidden\]\)\)\s+\[data-atum-main-split\]\s+> :first-child\s+\.atum-neutral-panel\[data-atum-right-card\] \{\s+display: none;/)
  })

  it('no longer attaches the neutral panel to the main card with a seam', () => {
    const neutral = rule('.atum-neutral-panel')

    expect(neutral).not.toContain('border-inline-start')
    expect(neutral).not.toContain('background')
  })

  it('keeps Work’s three cards on the frame: no joined main card under the view', () => {
    expect(rule('[data-atum-main]:has([data-atum-work])::before')).toContain('content: none;')
  })

  // REQ-DESKTOP-SHELL-POLISH-ISOLATION-01 (owner 2026-12-10): a browser tab opened in a chat's side panel, then
  // Work. The workbench stays mounted and unhidden after the Work view, so Work is the split's first child, and
  // the chat-beside-panel card painted white behind the transparent view: the desk between Work's cards turned
  // white. Evaluated against the real stylesheet, not its text.
  it('paints no main card behind the Work view while a chat’s side panel is still mounted beside it', () => {
    const cardRules = mainCardSelectors()

    const split = (first: string) => {
      document.body.innerHTML = `
        <main data-atum-shell data-atum-rail>
          <div data-atum-main>
            <div data-atum-main-split>
              ${first}
              <aside data-atum-workspace data-atum-drawer="false" data-atum-motion="closed"></aside>
            </div>
          </div>
        </main>`

      return document.querySelector<HTMLElement>('[data-atum-main-split] > :first-child')!
    }

    const matching = (element: Element) => cardRules.filter(selector => safeMatches(element, selector))

    // Control: beside the panel, a chat's column takes its own white card, so the check is not vacuous.
    expect(matching(split('<section data-atum-chat><header data-atum-main-header></header></section>'))).not.toEqual([])

    const work = split('<section data-atum-work><header data-atum-main-header></header><div data-atum-work-host></div></section>')
    expect(matching(work)).toEqual([])

    for (const inner of work.querySelectorAll('*')) {
      expect(matching(inner), inner.outerHTML).toEqual([])
    }

    // Its title band still reaches the window's edge, as with no panel mounted.
    expect(safeMatches(work.querySelector('[data-atum-main-header]')!, '[data-atum-shell] [data-atum-main-split] > [data-atum-work] > [data-atum-main-header]')).toBe(true)
    expect(rule('[data-atum-shell] [data-atum-main-split] > [data-atum-work] > [data-atum-main-header]')).toContain(
      'margin-inline-end: calc(-1 * var(--atum-panel-gap));'
    )
    document.body.innerHTML = ''
  })
})

/** Every selector (pseudo-element stripped) whose rule paints the main card's ground. */
function mainCardSelectors(): string[] {
  const css = styles.replace(/\/\*[\s\S]*?\*\//g, '')
  const selectors: string[] = []

  for (const [, prelude, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!/background(-color)?:\s*var\(--atum-main-bg\)/.test(body!)) {continue}
    selectors.push(...splitSelectorList(prelude!.trim()).map(selector => selector.replace(/::(before|after)$/, '')))
  }

  expect(selectors.length).toBeGreaterThan(0)

  return selectors
}

/** Splits a selector list on its top-level commas (never those inside `:not(…)` or `:has(…)`). */
function splitSelectorList(list: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0

  for (let index = 0; index < list.length; index++) {
    const char = list[index]

    if (char === '(') {depth++}
    else if (char === ')') {depth--}
    else if (char === ',' && depth === 0) {
      parts.push(list.slice(start, index).trim())
      start = index + 1
    }
  }

  parts.push(list.slice(start).trim())

  return parts.filter(Boolean)
}

function safeMatches(element: Element, selector: string): boolean {
  try {
    return element.matches(selector)
  } catch {
    return false
  }
}

describe('standard panel layout: every right pane adopts the card', () => {
  const matrix = sources(join(SRC, 'matrix'))

  it('leaves no right pane on a fixed width with a seam to the main card', () => {
    const offenders = matrix.flatMap(path => {
      const text = readFileSync(path, 'utf8')

      // The retired pattern: a pane pinned to the column's right edge at its own fixed width, with a seam and a shadow.
      return /absolute inset-y-0 (?:end|right)-0[^'"`]*\bw-\[|border-s border-\(--atum-panel-line\) bg-\(--atum-main-bg\) shadow-nous|pe-\[26rem\]|end-\[26rem\]/.test(text)
        ? [relative(SRC, path)]
        : []
    })

    expect(offenders).toEqual([])
  })

  it.each([
    ['matrix/drive.tsx', 'data-matrix-drive-folder-info'],
    ['matrix/store/your-store-panel.tsx', 'data-matrix-your-store'],
    ['matrix/team-space/channel-overview.tsx', 'data-team-space-channel-overview'],
    ['matrix/team-space/pinned-panel.tsx', 'data-matrix-pinned-panel'],
    ['matrix/team-space/channel-members-dialog.tsx', 'data-matrix-company-channel-members-panel'],
    ['matrix/company-workspace.tsx', 'data-matrix-company-search-pane'],
    ['matrix/company-workspace.tsx', 'data-matrix-company-members-panel'],
    ['matrix/company-board.tsx', 'data-company-card-detail'],
    ['matrix/company-wallet.tsx', 'data-company-wallet'],
    ['matrix/company-project-brief.tsx', 'data-company-project-brief'],
    ['matrix/thread-panel.tsx', 'data-matrix-thread-panel']
  ])('%s marks %s as the standard right card', (file, marker) => {
    const text = readFileSync(join(SRC, file), 'utf8')
    const at = text.indexOf(marker)

    expect(at, marker).toBeGreaterThan(0)
    // The marker and the card spread belong to the same element.
    expect(text.slice(at, text.indexOf('>', at))).toContain('ATUM_RIGHT_CARD')
  })

  it.each([
    ['matrix/company-workspace.tsx', 'data-matrix-company-workspace'],
    ['matrix/company-board.tsx', 'data-company-board'],
    ['matrix/company-marketplace.tsx', 'data-company-marketplace']
  ])('%s gives up the card’s width while an overlay card is open (%s)', (file, marker) => {
    const text = readFileSync(join(SRC, file), 'utf8')
    const at = text.indexOf(`${marker}\n`) >= 0 ? text.indexOf(`${marker}\n`) : text.indexOf(`${marker} `)

    expect(text.slice(at, text.indexOf('>', at))).toContain('ATUM_RIGHT_HOST')
  })

  it('reserves the card and the gap beside an open thread or pins, not a fixed 26rem', () => {
    const app = readFileSync(join(SRC, 'matrix/app.tsx'), 'utf8')

    expect(app).toContain("sidePanelOpen && !compact ? ATUM_RIGHT_CARD_RESERVE : ''")
    expect(app).toContain('<ComposerDock className={sidePanelOpen && !compact ? ATUM_RIGHT_CARD_RESERVE_END : undefined}>')
    expect(ATUM_RIGHT_CARD_RESERVE).toBe('pe-(--atum-right-reserve-w)')
    expect(ATUM_RIGHT_CARD_RESERVE_END).toBe('end-(--atum-right-reserve-w)')
    expect(ATUM_RIGHT_CARD).toEqual({ 'data-atum-right-card': '' })
    expect(ATUM_RIGHT_HOST).toEqual({ 'data-atum-right-host': '' })
  })
})

describe('standard panel layout: rendered panes', () => {
  const wrap = (value: React.ReactNode) => (
    <I18nProvider configClient={null} initialLocale="en">
      {value}
    </I18nProvider>
  )

  it('renders the pinned list as the right card beside the chat, and as the whole view at phone width', () => {
    const pinned = { canChange: false, entries: [] }
    const wide = render(wrap(<PinnedMessagesPanel compact={false} nameOf={() => ''} onClose={vi.fn()} onJump={vi.fn()} pinned={pinned} />))
    const pane = wide.container.querySelector('[data-matrix-pinned-panel]')!

    expect(pane.hasAttribute('data-atum-right-card')).toBe(true)
    expect(pane.className).not.toMatch(/border-s|w-\[/)
    wide.unmount()

    const phone = render(wrap(<PinnedMessagesPanel compact nameOf={() => ''} onClose={vi.fn()} onJump={vi.fn()} pinned={pinned} />))

    expect(phone.container.querySelector('[data-matrix-pinned-panel]')!.hasAttribute('data-atum-right-card')).toBe(false)
  })

  it('renders Team space’s channel overview as the right card', () => {
    const channel = {
      id: 'ch-1',
      companyId: 'co-1',
      displayName: 'design',
      visibility: 'public',
      state: 'active',
      topic: '',
      purpose: '',
      memberCount: 1,
      room: { state: 'ready', roomId: '!design:test' },
      projectId: null,
      channelGeneration: 1,
      wire: '1.4',
      actions: null
    } as unknown as CompanyChannelView

    const { container } = render(wrap(<TeamSpaceChannelOverview channel={channel} onClose={vi.fn()} onOpenBoard={vi.fn()} />))
    const overview = container.querySelector('[data-team-space-channel-overview]')!

    expect(overview.hasAttribute('data-atum-right-card')).toBe(true)
    expect(overview.classList.contains('atum-neutral-panel')).toBe(true)
  })

  it('opens Team space’s left card at the Chats roster card’s width', () => {
    expect(TEAM_SPACE_SIDEBAR_DEFAULT_WIDTH).toBe(ATUM_ROSTER_WIDTH - ATUM_PANEL_GAP)
    expect(TEAM_SPACE_SIDEBAR_DEFAULT_WIDTH).toBe(260)
  })

  it('claims the shared Team Space detail pane for wallet and project brief so the channel overview yields', () => {
    const workspace = readFileSync(join(SRC, 'matrix/company-workspace.tsx'), 'utf8')
    const board = readFileSync(join(SRC, 'matrix/company-board.tsx'), 'utf8')
    const marketplace = readFileSync(join(SRC, 'matrix/company-marketplace.tsx'), 'utf8')
    const brief = readFileSync(join(SRC, 'matrix/company-project-brief.tsx'), 'utf8')
    const wallet = readFileSync(join(SRC, 'matrix/company-wallet.tsx'), 'utf8')

    expect(workspace).toContain("useTeamSpaceDetailPane('wallet', Boolean(walletOpen && selectedCompanyId)")
    expect(workspace).toContain("useTeamSpaceDetailPane('brief', Boolean(briefProjectId && selectedCompanyId)")
    expect(board).not.toContain('board-brief')
    expect(board).toContain('setEditingCard(undefined)')
    expect(marketplace).toContain("useTeamSpaceDetailPane('marketplace-wallet', Boolean(fund && canAct)")
    expect(brief).toContain('TEAM_SPACE_DETAIL_PANE_CLASS')
    expect(wallet).toContain('TEAM_SPACE_DETAIL_PANE_CLASS')
  })
})
