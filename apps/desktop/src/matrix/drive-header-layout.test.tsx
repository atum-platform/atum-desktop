import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { AtumMainHeaderSurface } from '@/app/atum/shell-surface'
import { I18nProvider, type Locale } from '@/i18n'

import type { MatrixDriveBridge, MatrixDriveView } from '../../shared/matrix-drive'

import { MatrixDrive, MatrixDriveTitle } from './drive'
import { matrixDriveCopy } from './drive-copy'
import { $matrixDriveLayout, setMatrixDriveLayout } from './drive-finder'

/**
 * REQ-DRIVE-HEADER-OVERFLOW-01 (owner 2026-12-07, desktop .63): Drive's title bar wrapped "Up to date" into three
 * stacked words and slid "9 files only on this Mac" under the view switch. The causes were three flex contracts:
 * a wrappable status label in a shrinkable row, a `shrink-0` note that could not truncate, and a shrinkable,
 * end-justified controls group whose fixed-width buttons spilled leftward over the status. jsdom has no layout, so
 * these pin the CSS contract that keeps every item on one line and the two groups apart at any width.
 *
 * Round 2 (Codex review, Chromium): with the controls unshrinkable, at Electron's 400px minimum "More Drive actions"
 * sat at x=496–528 (P1-1), and at 650px Try again slid under the view switch (P1-2). The band now compacts by
 * container query and the status slot reserves its recovery action. The real geometry is proven in Chromium by
 * scripts/titlebar-geometry-proof.mjs; these pin the contract it relies on.
 */

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const SRC = resolve(__dirname, '..')
const styles = readFileSync(join(SRC, 'styles.css'), 'utf8')
// Simplified and Traditional Chinese are `zh` and `zh-hant` in the desktop's locale set.
const LOCALES: Locale[] = ['en', 'vi', 'ja', 'zh', 'zh-hant']

function view(overrides: Partial<MatrixDriveView> = {}): MatrixDriveView {
  return {
    state: 'ready',
    revision: 1,
    canGoBack: false,
    canBrowseLocally: true,
    rows: [],
    truncated: false,
    issues: [{ id: 'opaque-excluded', code: 'excluded', count: 9 }],
    ...overrides
  }
}

function bridgeFor(current: MatrixDriveView) {
  const same = async () => current

  return {
    read: same,
    connect: same,
    chooseFolder: async () => ({ cancelled: true as const }),
    cancelSignIn: same,
    disconnect: same,
    enter: same,
    back: same,
    open: async () => {},
    reveal: async () => {},
    taskStatus: async () => ({ state: 'ready' as const }),
    sendTask: async () => ({ state: 'not_sent' as const }),
    subscribe: () => () => {}
  } as MatrixDriveBridge
}

/** Drive under the real title bar surface, so its status and controls portal into the shared slots. */
function showInTitleBar(current: MatrixDriveView, locale: Locale = 'en') {
  return render(
    <I18nProvider configClient={null} initialLocale={locale}>
      <AtumMainHeaderSurface leadsRow={false} reserveOverlay={false}>
        <div className="flex min-w-0 flex-1 items-center gap-2.5" data-matrix-header-identity>
          <MatrixDriveTitle />
        </div>
      </AtumMainHeaderSurface>
      <MatrixDrive bridge={bridgeFor(current)} />
    </I18nProvider>
  )
}

function classes(element: Element | null) {
  expect(element).not.toBeNull()

  return (element!.getAttribute('class') ?? '').split(/\s+/)
}

function ruleBody(selector: string) {
  const at = styles.indexOf(`${selector} {`)
  expect(at, selector).toBeGreaterThanOrEqual(0)

  return styles.slice(at, styles.indexOf('}', at))
}

/** The body of one `@container atum-header (max-width: …)` block, braces balanced. */
function containerBlock(maxWidth: string) {
  const head = `@container atum-header (max-width: ${maxWidth}) {`
  const at = styles.indexOf(head)
  expect(at, head).toBeGreaterThanOrEqual(0)
  let depth = 0

  for (let index = at + head.length - 1; index < styles.length; index++) {
    depth += styles[index] === '{' ? 1 : styles[index] === '}' ? -1 : 0

    if (depth === 0) {
      return styles.slice(at + head.length, index)
    }
  }

  throw new Error(`unclosed ${head}`)
}

function stubResizeObserver() {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      disconnect() {}
      observe() {}
      unobserve() {}
    }
  )
}

describe('Drive title bar never wraps or collides (REQ-DRIVE-HEADER-OVERFLOW-01)', () => {
  it.each(LOCALES)(
    'keeps "%s" status and local-only note single-line and truncatable beside the controls',
    async locale => {
      stubResizeObserver()
      const copy = matrixDriveCopy[locale]
      showInTitleBar(view(), locale)

      const skippedLabel = copy.facts.skipped.many.replace('{count}', new Intl.NumberFormat(locale).format(9))
      const note = await screen.findByRole('button', { name: skippedLabel })
      const header = window.document.querySelector<HTMLElement>('[data-atum-main-header]')!
      const statusSlot = header.querySelector<HTMLElement>('[data-atum-page-status]')!
      const end = header.querySelector<HTMLElement>('[data-atum-main-header-end]')!

      // Status and note live in the start group's status slot; the view switch lives in the end group.
      const status = statusSlot.querySelector<HTMLElement>('[data-matrix-drive-sync-status]')!
      expect(status.getAttribute('role')).toBe('status')
      expect(status.textContent).toBe(copy.status.ready)
      expect(statusSlot.contains(note)).toBe(true)
      const switcher = within(end).getByRole('group', { name: copy.viewMode })
      expect(statusSlot.contains(switcher)).toBe(false)

      // 1. Single line: the status row and its label never wrap; the label truncates and keeps its words on hover.
      // The row keeps its mark (min-w-min); the words sit in a minmax(0, max-content) track, so they ask the
      // title bar for no room of their own at min-content (P1-2).
      expect(classes(status)).toEqual(expect.arrayContaining(['flex', 'min-w-min', 'whitespace-nowrap']))
      const label = status.querySelector('span[title]')!
      expect(classes(label)).toContain('truncate')
      expect(classes(label.parentElement)).toEqual(
        expect.arrayContaining(['grid', 'min-w-0', 'grid-cols-[minmax(0,max-content)]'])
      )
      expect(label.getAttribute('title')).toBe(copy.status.ready)
      expect(classes(status.querySelector('svg'))).toContain('shrink-0')

      // 2. The note may shrink (it gives way first) and truncates in one line; its name stays the full sentence.
      const noteClasses = classes(note)
      expect(noteClasses).toEqual(
        expect.arrayContaining(['grid', 'min-w-0', 'grid-cols-[minmax(0,max-content)]', 'whitespace-nowrap', 'shrink-[3]'])
      )
      expect(noteClasses).not.toContain('shrink-0')
      expect(classes(note.querySelector('span'))).toContain('truncate')
      expect(note.getAttribute('title')).toBe(skippedLabel)

      // 3. Containment: the slot gives way before the page name but never below its own min-content, and clips;
      // the title group clips; the controls never get narrower than they are, so they can't spill left.
      expect(classes(statusSlot)).toEqual(expect.arrayContaining(['min-w-min', 'shrink-[4]', 'overflow-clip']))
      expect(classes(statusSlot.parentElement)).toEqual(expect.arrayContaining(['min-w-0', 'flex-1', 'overflow-clip']))
      expect(statusSlot.parentElement!.hasAttribute('data-atum-main-header-title')).toBe(true)
      expect(classes(statusSlot.querySelector('[data-matrix-drive-status]'))).toEqual(
        expect.arrayContaining(['min-w-0', 'whitespace-nowrap'])
      )
      const endClasses = classes(end)
      expect(endClasses).toContain('min-w-min')
      expect(endClasses).not.toContain('min-w-0')
      expect(endClasses).toContain('[-webkit-app-region:no-drag]')
      expect(classes(switcher.parentElement)).toContain('shrink-0')
      expect(classes(header.querySelector('[data-matrix-drive-nav]'))).toEqual(
        expect.arrayContaining(['min-w-0', 'truncate'])
      )
      expect(header.className).toContain('[-webkit-app-region:drag]')
    }
  )

  it.each([
    ['syncing', 'syncing'],
    ['paused', 'paused'],
    ['offline', 'offline'],
    ['error', 'error'],
    ['reauthenticate', 'reauthenticate']
  ] as const)(
    'keeps the %s status line on one truncatable line with its recovery button unshrunk',
    async (state, key) => {
      stubResizeObserver()
      showInTitleBar(view({ state }))
      const statusSlot = window.document.querySelector<HTMLElement>('[data-atum-page-status]')!
      await within(statusSlot).findAllByRole('status')
      const status = statusSlot.querySelector<HTMLElement>('[data-matrix-drive-sync-status]')!
      expect(status.textContent).toContain(matrixDriveCopy.en.status[key])
      expect(classes(status)).toContain('whitespace-nowrap')
      expect(classes(status.querySelector('span[title]'))).toContain('truncate')
      expect(classes(status.firstElementChild)).toContain('shrink-0')
      // Owner Decision #7: the calm sync pill sits in the same status slot, beside the skipped-files note.
      expect(statusSlot.querySelector('[data-matrix-drive-sync-pill]')).not.toBeNull()

      for (const button of within(statusSlot).queryAllByRole('button')) {
        if (button.hasAttribute('data-matrix-drive-sync-pill')) {
          // The sync pill truncates like the skipped-files note: it asks for no width at min-content.
          expect(classes(button)).toEqual(expect.arrayContaining(['min-w-0', 'grid-cols-[minmax(0,max-content)]']))
        } else if (!button.hasAttribute('data-matrix-drive-skipped')) {
          expect(classes(button)).toContain('shrink-0')
        }
      }

      // P1-2: the recovery action is the slot's reserved room. Every other item in the status asks for no width
      // at min-content, so the slot's min-w-min is exactly the mark plus this button.
      const recovery = statusSlot.querySelector('[data-matrix-drive-recovery]')

      if (state === 'error' || state === 'reauthenticate' || state === 'paused') {
        expect(recovery).not.toBeNull()
        expect(recovery!.getAttribute('data-matrix-drive-recovery')).toBe('connect')
        expect(recovery!.textContent).toBe(state === 'paused' ? matrixDriveCopy.en.resume : matrixDriveCopy.en.retry)
        expect(classes(statusSlot)).toEqual(expect.arrayContaining(['min-w-min', 'overflow-clip']))
        expect(classes(status)).toContain('min-w-min')
      } else {
        expect(recovery).toBeNull()
      }
    }
  )

  it('folds the view buttons and grouping into one View menu that the narrow title bar shows (P1-1)', async () => {
    stubResizeObserver()
    setMatrixDriveLayout('icon')
    showInTitleBar(view())
    const end = window.document.querySelector<HTMLElement>('[data-atum-main-header-end]')!
    const copy = matrixDriveCopy.en

    const menu = await within(end).findByRole('button', { name: copy.viewMode })
    expect(menu.getAttribute('data-matrix-drive-view-menu')).toBe('icon')
    expect(within(end).getByRole('group', { name: copy.viewMode }).hasAttribute('data-matrix-drive-view-switch')).toBe(true)
    expect(end.querySelector('[data-matrix-drive-group-menu]')).not.toBeNull()
    expect(within(end).getByRole('button', { name: copy.more })).toBeTruthy()

    fireEvent.pointerDown(menu, { button: 0, ctrlKey: false, pointerType: 'mouse' })
    const choices = await screen.findAllByRole('menuitemradio')
    expect(choices.map(choice => choice.textContent)).toEqual(
      expect.arrayContaining([copy.gridView, copy.listView, copy.columnView, copy.galleryView, copy.groups.none])
    )
    fireEvent.click(screen.getByRole('menuitemradio', { name: copy.listView }))
    expect($matrixDriveLayout.get()).toBe('list')
    setMatrixDriveLayout('icon')
  })

  it('compacts the band by container query so every control fits at the 400px window (P1-1)', () => {
    stubResizeObserver()
    render(
      <AtumMainHeaderSurface leadsRow reserveOverlay={false} windowControls={<span data-atum-window-controls />}>
        <h1>Page</h1>
      </AtumMainHeaderSurface>
    )
    const header = window.document.querySelector<HTMLElement>('[data-atum-main-header]')!
    // The band is the `atum-header` size container the steps below query.
    expect(classes(header)).toContain('[container:atum-header/inline-size]')
    // The leading cluster never shrinks below what it holds; a left panel's alignment is only a basis.
    const lead = header.querySelector('[data-atum-main-header-lead]')
    expect(classes(lead)).toContain('min-w-min')
    expect(classes(lead)).not.toContain('shrink-0')

    const panelRule = ruleBody(
      '[data-atum-main][data-atum-team-roster] [data-atum-main-split] > [data-atum-chat] > [data-atum-main-header] > :first-child,\n[data-atum-work][data-atum-work-roster] > [data-atum-main-header] > :first-child'
    )

    expect(panelRule).toMatch(/flex-basis:\s*calc\(var\(--atum-left-panel-edge\)/)
    expect(panelRule).not.toMatch(/min-width:/)

    // Drive's compact View menu exists only inside a narrow band; elsewhere the four buttons show.
    expect(ruleBody('[data-matrix-drive-view-menu]')).toMatch(/display:\s*none/)
    const drive = containerBlock('40rem')
    expect(drive).toMatch(/\[data-matrix-drive-view-switch\],\s*\[data-matrix-drive-group-menu\]\s*\{\s*display:\s*none/)
    expect(drive).toMatch(/\[data-matrix-drive-view-menu\]\s*\{\s*display:\s*inline-flex/)
    // The brand, then Team space's duplicated buttons, then ← → and their spacer step aside, as whole items.
    expect(containerBlock('32rem')).toMatch(/\[data-atum-titlebar-mark\]\s*\{\s*display:\s*none/)
    expect(containerBlock('36rem')).toMatch(
      /\[data-matrix-company-members-button\],\s*\[data-matrix-threads-button\]\s*\{\s*display:\s*none/
    )
    expect(containerBlock('26rem')).toMatch(/\[data-matrix-nav-arrows\],\s*\[data-atum-leading-spacer\]\s*\{\s*display:\s*none/)
    // An open chat search gives way to its own min-width, and in a narrow band takes the controls' room.
    expect(ruleBody('[data-atum-main-header-end]:has(> .atum-chat-search[data-open])')).toMatch(/min-width:\s*0/)
    expect(containerBlock('44rem')).toMatch(/:not\(\.atum-chat-search\)\s*\{\s*display:\s*none/)
  })

  it('lets the page name size to its words but still truncate, so a long folder name cannot overflow the row', () => {
    const body = ruleBody('[data-matrix-header-identity]:has(+ [data-atum-page-status]:not(:empty))')
    expect(body).toMatch(/flex:\s*0 1 auto;/)
    expect(body).toMatch(/min-width:\s*0;/)
    expect(body).not.toMatch(/flex:\s*none/)
  })
})
