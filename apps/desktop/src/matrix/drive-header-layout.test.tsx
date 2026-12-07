import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { AtumMainHeaderSurface } from '@/app/atum/shell-surface'
import { I18nProvider, type Locale } from '@/i18n'

import type { MatrixDriveBridge, MatrixDriveView } from '../../shared/matrix-drive'

import { MatrixDrive, MatrixDriveTitle } from './drive'
import { matrixDriveCopy } from './drive-copy'

/**
 * REQ-DRIVE-HEADER-OVERFLOW-01 (owner 2026-12-07, desktop .63): Drive's title bar wrapped "Up to date" into three
 * stacked words and slid "9 files only on this Mac" under the view switch. The causes were three flex contracts:
 * a wrappable status label in a shrinkable row, a `shrink-0` note that could not truncate, and a shrinkable,
 * end-justified controls group whose fixed-width buttons spilled leftward over the status. jsdom has no layout, so
 * these pin the CSS contract that keeps every item on one line and the two groups apart at any width.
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

describe('Drive title bar never wraps or collides (REQ-DRIVE-HEADER-OVERFLOW-01)', () => {
  it.each(LOCALES)(
    'keeps "%s" status and local-only note single-line and truncatable beside the controls',
    async locale => {
      vi.stubGlobal(
        'ResizeObserver',
        class {
          disconnect() {}
          observe() {}
          unobserve() {}
        }
      )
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
      expect(classes(status)).toEqual(expect.arrayContaining(['flex', 'min-w-0', 'whitespace-nowrap']))
      const label = status.querySelector('span[title]')!
      expect(classes(label)).toEqual(expect.arrayContaining(['min-w-0', 'truncate']))
      expect(label.getAttribute('title')).toBe(copy.status.ready)
      expect(classes(status.querySelector('svg'))).toContain('shrink-0')

      // 2. The note may shrink (it gives way first) and truncates in one line; its name stays the full sentence.
      const noteClasses = classes(note)
      expect(noteClasses).toEqual(expect.arrayContaining(['min-w-0', 'truncate', 'whitespace-nowrap', 'shrink-[3]']))
      expect(noteClasses).not.toContain('shrink-0')
      expect(note.getAttribute('title')).toBe(skippedLabel)

      // 3. Containment: the slot gives way before the page name; the controls never shrink, so they can't spill left.
      expect(classes(statusSlot)).toEqual(expect.arrayContaining(['min-w-0', 'shrink-[4]']))
      expect(classes(statusSlot.querySelector('[data-matrix-drive-status]'))).toEqual(
        expect.arrayContaining(['min-w-0', 'whitespace-nowrap'])
      )
      const endClasses = classes(end)
      expect(endClasses).toContain('shrink-0')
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
      vi.stubGlobal(
        'ResizeObserver',
        class {
          disconnect() {}
          observe() {}
          unobserve() {}
        }
      )
      showInTitleBar(view({ state }))
      const statusSlot = window.document.querySelector<HTMLElement>('[data-atum-page-status]')!
      await within(statusSlot).findAllByRole('status')
      const status = statusSlot.querySelector<HTMLElement>('[data-matrix-drive-sync-status]')!
      expect(status.textContent).toContain(matrixDriveCopy.en.status[key])
      expect(classes(status)).toContain('whitespace-nowrap')
      expect(classes(status.querySelector('span[title]'))).toContain('truncate')
      expect(classes(status.firstElementChild)).toContain('shrink-0')

      for (const button of within(statusSlot).queryAllByRole('button')) {
        if (!button.hasAttribute('data-matrix-drive-skipped')) {
          expect(classes(button)).toContain('shrink-0')
        }
      }
    }
  )

  it('lets the page name size to its words but still truncate, so a long folder name cannot overflow the row', () => {
    const body = ruleBody('[data-matrix-header-identity]:has(+ [data-atum-page-status]:not(:empty))')
    expect(body).toMatch(/flex:\s*0 1 auto;/)
    expect(body).toMatch(/min-width:\s*0;/)
    expect(body).not.toMatch(/flex:\s*none/)
  })
})
