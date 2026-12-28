import { Fragment, lazy, type ReactNode, Suspense, useRef, useState } from 'react'

import { AtumBrandLockup } from '@/components/brand-mark'
import { Tip, TipSide } from '@/components/ui/tooltip'
import { ATUM_TITLEBAR_LIGHTS_CONTENT_RESERVATION } from '@/lib/atum-shell-geometry'
import { Briefcase, Compass, Folder, Laptop, LayoutSidebar, MessageCircle } from '@/lib/icons-core'
import { cn } from '@/lib/utils'
import { type SurfaceId, type SurfaceSet, type SurfaceState } from '@/store/surfaces'

const loadUnavailableSurfacePopover = () =>
  import('./unavailable-surface-popover').then(module => ({ default: module.UnavailableSurfacePopover }))
const LazyUnavailableSurfacePopover = lazy(loadUnavailableSurfacePopover)

function UnavailableSurfaceNavItem({
  help,
  icon,
  label,
  marker,
  state,
  status
}: {
  help: string
  icon: ReactNode
  label: string
  marker: string
  state: SurfaceState
  status: string
}) {
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const anchorRef = useRef<HTMLButtonElement>(null)

  return (
    <>
      <Tip label={label} side="right" sideOffset={8}>
        <button
          aria-disabled="true"
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-label={label}
          className="atum-nav-item relative"
          data-icon-only
          data-surface-state={state}
          onClick={() => {
            setMounted(true)
            setOpen(current => !current)
          }}
          onFocus={() => void loadUnavailableSurfacePopover()}
          onPointerEnter={() => void loadUnavailableSurfacePopover()}
          ref={anchorRef}
          type="button"
          {...{ [marker]: true }}
        >
          {icon}
        </button>
      </Tip>
      {(open || mounted) && (
        <Suspense fallback={null}>
          <LazyUnavailableSurfacePopover
            anchorRef={anchorRef}
            help={help}
            onOpenChange={setOpen}
            open={open}
            status={status}
          />
        </Suspense>
      )}
    </>
  )
}

export type AtumShellDestination = 'chat' | 'discover' | 'workplace' | 'drive' | 'work'

export interface AtumMainHeaderSurfaceProps extends React.ComponentProps<'div'> {
  actions?: ReactNode
  leadsRow: boolean
  reserveOverlay: boolean
  windowControls?: ReactNode
}

/** Layout-only header leaf for product shells that do not use Atum state. */
export function AtumMainHeaderSurface({
  actions,
  children,
  className,
  leadsRow,
  reserveOverlay,
  windowControls,
  ...props
}: AtumMainHeaderSurfaceProps) {
  return (
    <div
      className={cn(
        // A size container (`atum-header`, styles.css) so the band can compact itself at the window's
        // narrowest widths: the brand, then ← →, then a page's wide controls (REQ-DRIVE-HEADER-OVERFLOW-01).
        'flex h-(--atum-l-header) shrink-0 items-center gap-3 ps-3 [container:atum-header/inline-size] [-webkit-app-region:drag]',
        reserveOverlay ? 'pe-[max(0.75rem,var(--titlebar-tools-right,0.75rem))]' : 'pe-3',
        className
      )}
      data-atum-main-header
      {...props}
    >
      {/* Tips in the band open sideways, never down over a native view (owner 2026-11-27). */}
      <TipSide side="right">
        {/* Never narrower than what it holds (the lights' room, the toggle): a left panel's
            alignment (styles.css, `--atum-left-panel-edge`) is a basis that gives way first. */}
        {leadsRow && (
          <div className="flex min-w-min items-center" data-atum-main-header-lead>
            {windowControls}
          </div>
        )}
        {/* The page's name and status take the squeeze, clipped to their own room so nothing in them
            can ever paint under the controls. The clip margin keeps focus rings whole. */}
        <div
          className="flex min-w-0 flex-1 items-center justify-start overflow-clip [overflow-clip-margin:0.5rem]"
          data-atum-main-header-title
        >
          {children}
          {/* A page's status beside its name (Drive: "Up to date"). It gives way before the name
              (shrink-[4]) but keeps the room its own min-content asks for: a recovery action
              (Drive's Try again) and its mark stay whole and clickable while the words truncate. */}
          <div
            className="ms-2 flex min-w-min shrink-[4] items-center overflow-clip [overflow-clip-margin:0.25rem] empty:hidden"
            data-atum-page-status
          />
        </div>
      </TipSide>
      {/* The controls never get narrower than they are (REQ-DRIVE-HEADER-OVERFLOW-01): a `min-w-0`,
          end-justified group spilled its fixed-width buttons leftward over the page's status. Only a
          control built to give way (an open chat search, down to its own min-width) shrinks. At the
          window's minimum width the band compacts (styles.css, `@container atum-header`) so they fit. */}
      <div
        className="flex min-w-min items-center justify-end gap-0.5 [-webkit-app-region:no-drag]"
        data-atum-main-header-end
      >
        {/* A page's own title-bar controls (the Store's balance) mount here (Atum Kit: the title
            bar belongs to the page). */}
        <div className="flex items-center empty:hidden" data-atum-page-actions />
        <TipSide side="left">{actions}</TipSide>
      </div>
    </div>
  )
}

export interface AtumWindowControlsSurfaceProps {
  reserveLights: boolean
  sidebarLabel: string
  onToggleSidebar(): void
  showSidebarToggle?: boolean
  className?: string
}

/** Layout-only native-control reservation and sidebar-toggle leaf. */
export function AtumWindowControlsSurface({
  className,
  onToggleSidebar,
  reserveLights,
  sidebarLabel,
  showSidebarToggle = true
}: AtumWindowControlsSurfaceProps) {
  return (
    <div className={cn('flex shrink-0 items-center gap-2', className)} data-atum-window-controls>
      {reserveLights && (
        <span
          aria-hidden
          className="block h-3.5 shrink-0"
          data-atum-traffic-lights
          style={{ width: ATUM_TITLEBAR_LIGHTS_CONTENT_RESERVATION }}
        />
      )}
      {/* Stay in the titlebar band: a bottom tip overlaps native document
          content when Escape returns focus from the compact roster. */}
      {showSidebarToggle && (
        <Tip label={sidebarLabel} side="right">
          <button
            aria-label={sidebarLabel}
            className="atum-icon-btn relative size-7 shrink-0 after:absolute after:-inset-1 [-webkit-app-region:no-drag]"
            data-atum-sidebar-toggle
            data-icon-only
            onClick={onToggleSidebar}
            type="button"
          >
            <LayoutSidebar aria-hidden className="size-[1.125rem]" />
          </button>
        </Tip>
      )}
      {/* Every screen's title bar wears the Atum mark and name after the lights and the toggle, where T3
          wears its wordmark (owner 2026-11-25): one place on every screen, never inside a left panel.
          The bare mark and the word, no tile (owner 2026-11-27). */}
      <AtumBrandLockup data-atum-titlebar-mark />
    </div>
  )
}

export interface SurfaceStatusCopy {
  comingSoon: string
  comingSoonHelp: string
  needsSetup: string
  needsUpdate: string
  needsUpdateHelp: string
}

export interface AtumNavSwitchSurfaceProps {
  /** Matrix's complete projection. Other shells retain their explicit presentation props. */
  surfaces?: SurfaceSet
  surfaceCopy?: SurfaceStatusCopy
  ariaLabel: string
  destination: AtumShellDestination
  homeLabel: string
  discoverLabel: string
  /** Canonical shells opt in to the integrated Drive destination. */
  driveLabel?: string
  /** When present, Discover remains visible but cannot become an active destination. */
  disabledDiscoverLabel?: string
  /**
   * A shell that passes this keeps Workplace (the Team space) as a visible, coming-soon
   * future destination. Without it an unavailable Workplace is not drawn at all, so a
   * shell that hides it has to say so by leaving this out.
   */
  workplaceSoonLabel?: string
  workplaceLabel?: string
  workplaceAvailable?: boolean
  /** Something waits in Workplace: a count of mentions, else a dot. `label` names it for assistive tech. */
  workplaceBadge?: { mentions: number; label: string }
  /**
   * The other places' badges (layout r2 G, owner 2026-11-24; they replace the bell): `waiting` a red
   * count, `new` an ink dot, `problem` a red dot (Drive only). `label` names it for assistive tech.
   */
  badges?: Partial<Record<Exclude<SurfaceId, 'teamSpace'>, AtumRailBadge>>
  /**
   * Self-work slice A: Work, drawn right below Chats when present. Not a platform surface id yet (§9.1):
   * the shell passes it only while main reports Work for this account on this Mac.
   */
  workLabel?: string
  /** Work's badge (layout r2 G): a red count of threads asking for the person, an ink dot for one that finished. */
  workBadge?: AtumRailBadge
  onDestinationChange(destination: AtumShellDestination): void
  tray?: boolean
}

export type AtumRailBadge =
  | { kind: 'waiting'; count: number; label: string }
  | { kind: 'new'; label: string }
  | { kind: 'problem'; label: string }

const NAV_PLACES = {
  home: { destination: 'chat', Icon: MessageCircle, marker: 'data-atum-nav-home' },
  drive: { destination: 'drive', Icon: Folder, marker: 'data-atum-nav-drive' },
  discover: { destination: 'discover', Icon: Compass, marker: 'data-atum-nav-discover' },
  teamSpace: { destination: 'workplace', Icon: Briefcase, marker: 'data-atum-nav-workplace' }
} as const

/** The rail's order (Atum Kit mockups): Chats, Store, Drive, then Team space after the divider.
 *  SURFACE_IDS keeps the platform's order; only the drawing follows this one. */
const RAIL_ORDER: readonly SurfaceId[] = ['home', 'drive', 'discover', 'teamSpace']

/** Presentation-only destination switch for a shell with its own navigation state. */
export function AtumNavSwitchSurface({
  ariaLabel,
  destination,
  disabledDiscoverLabel,
  discoverLabel,
  driveLabel,
  homeLabel,
  onDestinationChange,
  surfaceCopy = {
    comingSoon: 'Coming soon',
    comingSoonHelp: 'This place is not ready yet.',
    needsSetup: 'Set up',
    needsUpdate: 'Update required',
    needsUpdateHelp: 'Update Atum to open this place.'
  },
  surfaces,
  tray = false,
  workplaceAvailable = false,
  workLabel,
  workBadge,
  workplaceBadge,
  workplaceLabel,
  workplaceSoonLabel,
  badges
}: AtumNavSwitchSurfaceProps) {
  const labels: Record<SurfaceId, string> = {
    home: homeLabel,
    drive: driveLabel ?? 'Drive',
    discover: discoverLabel,
    teamSpace: workplaceLabel ?? 'Workplace'
  }

  const legacyStates: Record<SurfaceId, SurfaceState> = {
    home: 'on',
    drive: driveLabel ? 'on' : 'hidden',
    discover: disabledDiscoverLabel ? 'coming_soon' : 'on',
    teamSpace: workplaceAvailable ? 'on' : workplaceSoonLabel ? 'coming_soon' : 'hidden'
  }

  const item = (id: SurfaceId, state: SurfaceState) => {
    const { destination: target, Icon, marker } = NAV_PLACES[id]
    const unavailable = state === 'coming_soon' || state === 'needs_update'

    const status =
      state === 'coming_soon'
        ? surfaceCopy.comingSoon
        : state === 'needs_update'
          ? surfaceCopy.needsUpdate
          : state === 'needs_setup'
            ? surfaceCopy.needsSetup
            : ''

    const placeBadge: AtumRailBadge | undefined = unavailable
      ? undefined
      : id === 'teamSpace'
        ? workplaceBadge &&
          (workplaceBadge.mentions > 0
            ? { kind: 'waiting', count: workplaceBadge.mentions, label: workplaceBadge.label }
            : { kind: 'new', label: workplaceBadge.label })
        : badges?.[id]

    const label = placeBadge
      ? `${labels[id]} · ${placeBadge.label}${placeBadge.kind === 'waiting' ? `: ${placeBadge.count}` : ''}`
      : state === 'coming_soon' && id === 'teamSpace' && workplaceSoonLabel
        ? workplaceSoonLabel
        : state === 'coming_soon' && id === 'discover' && disabledDiscoverLabel
          ? disabledDiscoverLabel
          : status
            ? `${labels[id]} · ${status}`
            : labels[id]

    const current = destination === target && !unavailable

    if (unavailable) {
      return (
        <UnavailableSurfaceNavItem
          help={state === 'coming_soon' ? surfaceCopy.comingSoonHelp : surfaceCopy.needsUpdateHelp}
          icon={<Icon aria-hidden className="size-4" />}
          label={label}
          marker={marker}
          state={state}
          status={status}
        />
      )
    }

    const button = (
      <button
        aria-current={current ? 'page' : undefined}
        aria-label={label}
        className="atum-nav-item relative"
        data-icon-only
        data-surface-state={state}
        onClick={() => onDestinationChange(target)}
        type="button"
        {...{ [marker]: true }}
      >
        {/* The place you are in draws its glyph solid (Phosphor Fill), as in the mockups. */}
        <Icon aria-hidden className={cn('size-4', current && 'fill-current')} />
        {placeBadge && <RailBadgeMark badge={placeBadge} />}
      </button>
    )

    return (
      <Tip label={label} side="right" sideOffset={8}>
        {button}
      </Tip>
    )
  }

  return (
    <nav
      aria-label={ariaLabel}
      className={`${tray ? 'atum-nav-tray' : 'atum-nav-switch'} [-webkit-app-region:no-drag]`}
      data-atum-nav-switch
      data-atum-nav-tray={tray ? true : undefined}
    >
      {RAIL_ORDER.map(id => {
        const state = surfaces?.[id].state ?? legacyStates[id]

        return state === 'hidden' ? null : (
          <Fragment key={id}>
            {id === 'teamSpace' && <span aria-hidden className="atum-nav-divider" />}
            {item(id, state)}
            {id === 'home' && workLabel && (
              <Tip label={workLabel} side="right" sideOffset={8}>
                <button
                  aria-current={destination === 'work' ? 'page' : undefined}
                  aria-label={
                    workBadge
                      ? `${workLabel} · ${workBadge.label}${workBadge.kind === 'waiting' ? `: ${workBadge.count}` : ''}`
                      : workLabel
                  }
                  className="atum-nav-item relative"
                  data-atum-nav-work
                  data-icon-only
                  data-surface-state="on"
                  onClick={() => onDestinationChange('work')}
                  type="button"
                >
                  <Laptop aria-hidden className={cn('size-4', destination === 'work' && 'fill-current')} />
                  {workBadge && <RailBadgeMark badge={workBadge} />}
                </button>
              </Tip>
            )}
          </Fragment>
        )
      })}
    </nav>
  )
}

/** Red count: waiting for you; ink dot: new; red dot: a problem only you can fix (layout r2 G). */
function RailBadgeMark({ badge }: { badge: AtumRailBadge }) {
  return (
    <span
      aria-hidden
      className={cn(
        'absolute grid place-items-center rounded-full text-[0.5625rem] leading-none font-semibold text-(--atum-on-accent)',
        badge.kind === 'waiting'
          ? 'top-0 right-0 h-3.5 min-w-3.5 bg-(--atum-danger) px-1'
          : badge.kind === 'problem'
            ? 'top-1 right-1 size-2 bg-(--atum-danger)'
            : 'top-1 right-1 size-2 bg-(--atum-ink)'
      )}
      data-atum-nav-badge={badge.kind === 'waiting' ? 'mention' : badge.kind === 'problem' ? 'problem' : 'unread'}
    >
      {badge.kind === 'waiting' ? (badge.count > 99 ? '99+' : badge.count) : null}
    </span>
  )
}
