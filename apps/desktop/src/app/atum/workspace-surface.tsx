import { type ReactNode, useEffect, useLayoutEffect, useRef } from 'react'

import { Tip, TipSide } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { ATUM_WORKSPACE_MAX_PERCENT, ATUM_WORKSPACE_MIN_PERCENT, fitAtumSidePanelWidth } from '@/lib/atum-shell-geometry'
import { ArrowsDiagonal, ArrowsDiagonalMinimize, LayoutSidebarRight, Plus, X } from '@/lib/icons'
import { FOCUSED_LOCAL_TAB_CLOSE_EVENT } from '@/lib/local-tab-close'
import { cn } from '@/lib/utils'
import { holdAppViewOverlay } from '@/store/app-view-overlay'

export interface WorkspaceSurfaceTab {
  id: string
  title: string
  icon: ReactNode
  indicator?: ReactNode
  /** Always first and always in sight, at the left of the strip, with no ×: the panel's own root. */
  pinned?: boolean
}

/** Shared visual workbench. Account, tabs and file authority belong to its caller. */
export function AtumWorkspaceSurface({
  tabs,
  activeId,
  panelId,
  children,
  percent,
  onPercentChange,
  onActivate,
  onCloseTab,
  onAdd,
  onClose,
  onExpand,
  windowControls,
  hidden = false,
  drawer = false,
  fullFrame = false,
  motionPhase = 'open',
  onMotionEnd,
  minWidth,
  preferredWidth,
  fitWidth,
  onWidthChange
}: {
  tabs: WorkspaceSurfaceTab[]
  activeId?: string
  panelId: string
  children: ReactNode
  percent: number
  onPercentChange(value: number): void
  onActivate(id: string): void
  onCloseTab(id: string): void
  onAdd?(): void
  onClose(): void
  onExpand(value: boolean): void
  windowControls?: ReactNode
  hidden?: boolean
  drawer?: boolean
  fullFrame?: boolean
  motionPhase?: 'entering' | 'open' | 'exiting'
  onMotionEnd?(): void
  /** A px floor for the split column (the chat still keeps the percent ceiling). */
  minWidth?: number
  /** A remembered px width for the split column, applied while it fits. */
  preferredWidth?: number | null
  /** Narrows a remembered width to what the split can hold beside its neighbour (px in, px out). */
  fitWidth?(preferred: number, split: number): number
  /** The px width the person settled on by dragging or with the keyboard. */
  onWidthChange?(width: number): void
}) {
  const { t } = useI18n()
  const asideRef = useRef<HTMLElement>(null)
  const tablistRef = useRef<HTMLDivElement>(null)
  const resizeCleanup = useRef<(() => void) | null>(null)
  useEffect(() => () => resizeCleanup.current?.(), [])
  const active = tabs.find(tab => tab.id === activeId)
  const overFrame = drawer || fullFrame
  // A native app view sits above the DOM and cannot follow a CSS transform,
  // so it is detached while the drawer slides in or out. It must attach again
  // once the drawer has settled: at drawer widths this panel *is* where an
  // app view lives, and holding for as long as the drawer is mounted left
  // every app view permanently detached — a blank tab body, because the view
  // paints the content and the DOM has nothing to show in its place.
  // A layout effect, so the hold is taken before the drawer's transform
  // paints: a passive effect can leave one frame where the native view sits
  // still over a moving drawer.
  useLayoutEffect(
    () => (hidden || (drawer && motionPhase !== 'open') ? holdAppViewOverlay() : undefined),
    [hidden, drawer, motionPhase]
  )

  useEffect(() => {
    if (!drawer || hidden) {
      return
    }

    const previous = document.activeElement as HTMLElement | null
    asideRef.current?.focus()

    return () => previous?.focus()
  }, [drawer, hidden])

  useEffect(() => {
    const node = tablistRef.current

    if (!node) {
      return
    }

    const onClose = (event: Event) => {
      if (active && !active.pinned) {
        event.preventDefault()
        onCloseTab(active.id)
      }
    }

    node.addEventListener(FOCUSED_LOCAL_TAB_CLOSE_EVENT, onClose)

    return () => node.removeEventListener(FOCUSED_LOCAL_TAB_CLOSE_EVENT, onClose)
  }, [active, onCloseTab])

  useLayoutEffect(() => {
    if (!hidden) {
      tablistRef.current?.querySelector('[role="tab"][aria-selected="true"]')?.parentElement
        ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    }
  }, [activeId, hidden])

  const onTabsKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const tabs = Array.from(tablistRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [])
    const index = tabs.indexOf(event.target as HTMLButtonElement)
    const modifier = event.metaKey || event.ctrlKey

    if (modifier && !event.shiftKey && event.key.toLowerCase() === 't' && onAdd) {
      event.preventDefault()
      onAdd()

      return
    }

    if (modifier && !event.shiftKey && event.key.toLowerCase() === 'w' && active && !active.pinned) {
      event.preventDefault()
      onCloseTab(active.id)

      return
    }

    if (index < 0 || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      return
    }

    event.preventDefault()

    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? tabs.length - 1
          : event.key === 'ArrowLeft'
            ? (index - 1 + tabs.length) % tabs.length
            : (index + 1) % tabs.length

    tabs[next]?.focus()
    tabs[next]?.click()
  }

  const splitWidth = () => Math.max(1, asideRef.current?.parentElement?.getBoundingClientRect().width ?? 1)

  const clampPercent = (value: number, split: number) => {
    const floor = minWidth ? Math.min(ATUM_WORKSPACE_MAX_PERCENT, (minWidth / split) * 100) : 0

    return Math.max(ATUM_WORKSPACE_MIN_PERCENT, floor, Math.min(ATUM_WORKSPACE_MAX_PERCENT, value))
  }

  // A remembered width and the px floor follow the split on mount, on a change of either, and
  // on a window resize: the column keeps its px width while it fits, never below the floor.
  const sizing = useRef({ percent, onPercentChange, fitWidth })
  sizing.current = { percent, onPercentChange, fitWidth }
  useLayoutEffect(() => {
    if (overFrame || hidden || (!minWidth && preferredWidth == null)) {
      return
    }

    const fit = () => {
      const split = splitWidth()
      const current = sizing.current.percent
      const narrow = sizing.current.fitWidth ?? fitAtumSidePanelWidth
      const width = preferredWidth != null ? (narrow ? narrow(preferredWidth, split) : preferredWidth) : null
      const target = clampPercent(width != null ? (width / split) * 100 : current, split)

      if (Math.abs(target - current) >= 0.25) {
        sizing.current.onPercentChange(target)
      }
    }

    fit()
    window.addEventListener('resize', fit)

    return () => window.removeEventListener('resize', fit)
    // `clampPercent`/`splitWidth` read only refs and these props.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hidden, minWidth, overFrame, preferredWidth])

  const startResize = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    resizeCleanup.current?.()
    const startX = event.clientX
    const startPercent = percent
    // The split is the whole main region: the sidebar column beside it has no
    // gutter any more, so nothing is subtracted from the measured width.
    const split = splitWidth()
    let latest = percent

    const onMove = (move: PointerEvent) => {
      latest = clampPercent(startPercent + ((startX - move.clientX) / split) * 100, split)
      onPercentChange(latest)
    }

    const onUp = () => {
      if (latest !== startPercent) {
        onWidthChange?.((latest / 100) * split)
      }

      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    resizeCleanup.current = onUp
  }

  const pinned = tabs.filter(tab => tab.pinned)

  const drawTab = (tab: WorkspaceSurfaceTab) => {
    const title = tab.title
    const selected = tab.id === active?.id

    return (
      <div
        className={cn(
          'flex h-[1.875rem] max-w-52 items-center rounded-[var(--atum-r-tab)] text-[0.8125rem] [-webkit-app-region:no-drag]',
          // A pinned root gives way before it pushes the others out of a narrow panel.
          tab.pinned ? 'min-w-0 shrink' : 'shrink-0',
          selected
            ? 'atum-tab-active font-medium text-(--atum-ink)'
            : 'text-(--atum-ink-muted) hover:bg-(--atum-sunk)'
        )}
        key={tab.id}
      >
        <button
          aria-controls={panelId}
          aria-selected={selected}
          className={cn(
            'flex h-full min-w-0 items-center gap-2 ps-3',
            selected && !tab.pinned ? 'pe-1' : 'pe-3'
          )}
          onClick={() => onActivate(tab.id)}
          role="tab"
          type="button"
        >
          {tab.icon}
          <span className="truncate">{title}</span>
          {tab.indicator}
        </button>
        {selected && !tab.pinned && (
          <Tip label={`${t.atum.workspace.close}: ${title}`}>
            <button
              aria-label={`${t.atum.workspace.close}: ${title}`}
              className="me-2 grid size-4 shrink-0 place-items-center rounded-full text-(--atum-ink-faint) hover:text-(--atum-ink)"
              data-icon-only
              onClick={() => onCloseTab(tab.id)}
              type="button"
            >
              <X className="size-3" />
            </button>
          </Tip>
        )}
      </div>
    )
  }

  return (
    <>
      <aside
        aria-label={t.atum.workspace.title}
        className={cn(
          'relative flex shrink-0 flex-col overflow-hidden [-webkit-app-region:no-drag]',
          // Full-frame over the chat: narrow (mock 2g), or expanded by hand.
          hidden && '!hidden',
          overFrame && 'absolute inset-0 z-30'
        )}
        data-atum-drawer={drawer ? 'true' : 'false'}
        data-atum-full-frame={fullFrame ? 'true' : 'false'}
        data-atum-motion={motionPhase}
        data-atum-workspace
        // Covering the chat means covering its composer. Without this marker
        // type-to-focus, soft `/` and Enter keep reaching a composer nobody can
        // see, so keystrokes meant for the document land in the chat box.
        data-overlay-surface={overFrame ? '' : undefined}
        hidden={hidden}
        inert={hidden || undefined}
        onTransitionEnd={onMotionEnd}
        ref={asideRef}
        tabIndex={-1}
      >
        {!overFrame && (
          <div
            aria-label={t.atum.workspace.resize}
            aria-orientation="vertical"
            aria-valuemax={ATUM_WORKSPACE_MAX_PERCENT}
            aria-valuemin={ATUM_WORKSPACE_MIN_PERCENT}
            aria-valuenow={percent}
            className="absolute inset-y-0 left-0 z-10 w-1.5 cursor-col-resize"
            onKeyDown={event => {
              const change = event.key === 'ArrowLeft' ? 2 : event.key === 'ArrowRight' ? -2 : 0

              if (change) {
                event.preventDefault()
                const split = splitWidth()
                const next = clampPercent(percent + change, split)
                onPercentChange(next)
                onWidthChange?.((next / 100) * split)
              }
            }}
            onPointerDown={startResize}
            role="separator"
            tabIndex={0}
          />
        )}
        {/* The tab bar IS this column's top row, at the shell's one row height
            (`--atum-l-header`): tab 30 r9 13px muted, the active tab a glass
            chip with × inside, "+" opens the launcher; right cluster: expand,
            close panel. When the panel owns the frame (narrow, or expanded) it
            is the leftmost column, so the window controls lead it. The right
            padding reserves the native window-control overlay on Windows and
            Linux — this column is always the rightmost while it shows. */}
        <div
          className="flex h-(--atum-l-header) shrink-0 items-center gap-1.5 ps-3 pe-[max(0.625rem,var(--titlebar-tools-right,0.625rem))] [-webkit-app-region:drag]"
          data-atum-workspace-tabbar
          data-local-keybinds={`${tabs.length ? 'ctrl+w mod+w ' : ''}${onAdd ? 'ctrl+t mod+t' : ''}`.trim()}
          onKeyDown={onTabsKeyDown}
        >
          {overFrame && windowControls}
          {/* The band's tips open sideways, never down over a document's native view (owner 2026-11-27). */}
          <TipSide side="left">
          <div
            aria-label={t.dm.artifact.tabsAria}
            className="flex min-w-0 flex-1 items-center gap-1.5"
            ref={tablistRef}
            role="tablist"
          >
            {/* A pinned root stands outside the scroller: however many tabs are open, it stays at the left. */}
            {pinned.length > 0 && (
              <div
                className={cn('flex shrink-0 items-center gap-1.5', pinned.length < tabs.length ? 'max-w-[50%]' : 'max-w-full')}
                data-atum-workspace-pinned
              >
                {pinned.map(drawTab)}
              </div>
            )}
            {/* Only the other tabs scroll. Keep New beside the last tab until they fill the available width. */}
            <div className="flex min-w-0 items-center gap-1.5 overflow-x-auto [scrollbar-width:none]">
            {tabs.filter(tab => !tab.pinned).map(drawTab)}
            </div>
            {onAdd && (
              <Tip label={t.atum.workspace.launcherAdd}>
                <button
                  aria-label={t.atum.workspace.launcherAdd}
                  className="atum-icon-btn relative size-7 shrink-0 after:absolute after:-inset-1"
                  data-atum-workspace-add
                  data-icon-only
                  onClick={onAdd}
                  type="button"
                >
                  <Plus className="size-4" />
                </button>
              </Tip>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-0.5 [-webkit-app-region:no-drag]">
            {/* A narrow window is already full-frame and has no split to go back
                to, so the control is only offered where it means something. */}
            {!drawer && (
              <Tip label={fullFrame ? t.atum.workspace.collapse : t.atum.workspace.expand}>
                <button
                  aria-label={fullFrame ? t.atum.workspace.collapse : t.atum.workspace.expand}
                  aria-pressed={fullFrame}
                  className="atum-icon-btn relative size-7 after:absolute after:-inset-1"
                  data-atum-workspace-expand
                  data-icon-only
                  onClick={() => onExpand(!fullFrame)}
                  type="button"
                >
                  {fullFrame ? <ArrowsDiagonalMinimize className="size-4" /> : <ArrowsDiagonal className="size-4" />}
                </button>
              </Tip>
            )}
            {/* The panel toggle, last as on every screen, pressed while its panel is open (layout r1 C). */}
            <Tip label={t.atum.workspace.close}>
              <button
                aria-label={t.atum.workspace.close}
                aria-pressed
                className="atum-icon-btn relative size-7 after:absolute after:-inset-1"
                data-icon-only
                data-testid="atum-workspace-close"
                onClick={() => onClose()}
                type="button"
              >
                <LayoutSidebarRight className="size-[1.125rem]" />
              </button>
            </Tip>
          </div>
          </TipSide>
        </div>
        <div className="min-h-0 flex-1 overflow-hidden" id={panelId} role={active ? 'tabpanel' : 'region'}>
          {children}
        </div>
      </aside>
      {drawer && !hidden && (
        <button
          aria-label={t.atum.workspace.close}
          className="atum-drawer-scrim absolute inset-0 z-20"
          data-atum-motion={motionPhase}
          onClick={onClose}
          type="button"
        />
      )}
    </>
  )
}
