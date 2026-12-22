import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'
import {
  ATUM_SIDE_PANEL_DEFAULT_WIDTH,
  ATUM_WORKSPACE_MAX_PERCENT,
  ATUM_WORKSPACE_MIN_PERCENT,
  atumSidePanelPercent,
  fitAtumSidePanelWidth
} from '@/lib/atum-shell-geometry'

import { AtumWorkspaceSurface } from './workspace-surface'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

/** The surface in a split `split` px wide (jsdom has no layout: the split reports its width). */
function surface(split: number, props: { preferredWidth?: number; onWidthChange?(width: number): void } = {}) {
  const onPercentChange = vi.fn()

  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return { width: this.hasAttribute('data-split') ? split : 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect
  })

  render(
    <I18nProvider configClient={null} initialLocale="en">
      <div data-split>
        <AtumWorkspaceSurface
          onActivate={() => {}}
          onClose={() => {}}
          onCloseTab={() => {}}
          onExpand={() => {}}
          onPercentChange={onPercentChange}
          panelId="panel"
          percent={50}
          tabs={[]}
          {...props}
        >
          <p>Panel</p>
        </AtumWorkspaceSurface>
      </div>
    </I18nProvider>
  )

  return onPercentChange
}

// REQ-DESKTOP-SHELL-POLISH-ISOLATION-01 (owner 2026-12-10): the chat's and an app's side panel opened at half the
// window, far wider than Work's. Work's right panel opens 540 px wide (atum-work `usePreviewPanelInlineSize`,
// `PREVIEW_PANEL_DEFAULT_WIDTH`); Atum's side panels now open at the same width.
describe('side panel default width', () => {
  it('matches Work’s right panel, narrowed only to keep the chat readable', () => {
    expect(ATUM_SIDE_PANEL_DEFAULT_WIDTH).toBe(540)
    expect(fitAtumSidePanelWidth(540, 1500)).toBe(540)
    // 900 px of split: the chat keeps its 440 px, the panel takes the rest.
    expect(fitAtumSidePanelWidth(540, 900)).toBe(460)
    // Never under the panel's own 360 px floor.
    expect(fitAtumSidePanelWidth(540, 600)).toBe(360)
    expect(atumSidePanelPercent(540, 1350)).toBe(40)
    expect(atumSidePanelPercent(540, 600)).toBe(ATUM_WORKSPACE_MAX_PERCENT)
    expect(atumSidePanelPercent(200, 1500)).toBe(ATUM_WORKSPACE_MIN_PERCENT)
  })

  it('opens the split column at 540 px on a wide split, not half of it', () => {
    const onPercentChange = surface(1350, { preferredWidth: ATUM_SIDE_PANEL_DEFAULT_WIDTH })

    expect(onPercentChange).toHaveBeenLastCalledWith(40)
  })

  it('gives the chat its floor on a narrower split', () => {
    const onPercentChange = surface(900, { preferredWidth: ATUM_SIDE_PANEL_DEFAULT_WIDTH })

    expect(onPercentChange.mock.lastCall?.[0]).toBeCloseTo((460 / 900) * 100)
  })

  it('keeps a dragged width instead of the default', () => {
    const onPercentChange = surface(1350, { preferredWidth: 810 })

    expect(onPercentChange).toHaveBeenLastCalledWith(60)
  })
})

// OR-EXT-6: an app's panel is a pinned root tab with ordinary tabs beside it.
describe('a pinned root tab', () => {
  const strip = (activeId: string, others = 2) => {
    const onActivate = vi.fn()
    const onCloseTab = vi.fn()

    render(
      <I18nProvider configClient={null} initialLocale="en">
        <AtumWorkspaceSurface
          activeId={activeId}
          onActivate={onActivate}
          onAdd={() => {}}
          onClose={() => {}}
          onCloseTab={onCloseTab}
          onExpand={() => {}}
          onPercentChange={() => {}}
          panelId="panel"
          percent={50}
          tabs={[
            // Listed last on purpose: pinned tabs lead whatever the order.
            ...Array.from({ length: others }, (_, index) => ({ id: `page-${index}`, title: `Page ${index}`, icon: null })),
            { id: 'home', title: 'Orchid', icon: null, pinned: true }
          ]}
        >
          <p>Panel</p>
        </AtumWorkspaceSurface>
      </I18nProvider>
    )

    return { onActivate, onCloseTab }
  }

  it('leads the strip outside the part that scrolls, with no ×', () => {
    strip('home')
    const tabs = screen.getAllByRole('tab')
    expect(tabs.map(tab => tab.textContent)).toEqual(['Orchid', 'Page 0', 'Page 1'])
    expect(tabs[0]!.closest('[data-atum-workspace-pinned]')).toBeTruthy()
    expect(tabs[0]!.closest('.overflow-x-auto')).toBeNull()
    expect(tabs[1]!.closest('.overflow-x-auto')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Close.*Orchid$/u })).toBeNull()
  })

  it('stays through Close tab’s shortcut, which closes only an ordinary tab', () => {
    const root = strip('home')
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Orchid' }), { key: 'w', ctrlKey: true })
    expect(root.onCloseTab).not.toHaveBeenCalled()
    cleanup()

    const page = strip('page-1')
    fireEvent.click(screen.getByRole('button', { name: /^Close.*Page 1$/u }))
    expect(page.onCloseTab).toHaveBeenCalledExactlyOnceWith('page-1')
    fireEvent.click(screen.getByRole('tab', { name: 'Orchid' }))
    expect(page.onActivate).toHaveBeenCalledExactlyOnceWith('home')
  })

  it('keeps its strip as the only tab', () => {
    strip('home', 0)
    expect(document.querySelector('[data-atum-workspace-tabbar]')).toBeTruthy()
    expect(screen.getAllByRole('tab')).toHaveLength(1)
    expect(screen.getByRole('tab').getAttribute('aria-selected')).toBe('true')
  })
})
