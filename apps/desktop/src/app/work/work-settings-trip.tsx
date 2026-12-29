import { useStore } from '@nanostores/react'
import { useEffect, useRef } from 'react'

import { ArrowLeft } from '@/lib/icons'
import { resolveSettingsSection } from '@/matrix/settings-index'
import { useSettingsIndexCopy } from '@/matrix/settings-index-copy'
import { $workSettingsTrip, endWorkSettingsTrip, requestMatrixSettings, type WorkSettingsTrip } from '@/matrix/settings-requests'

import type { MatrixWorkBridge, MatrixWorkProjection } from '../../../shared/matrix-work'

import { setWorkActive } from './store'

type TripBridge = Pick<MatrixWorkBridge, 'leaveSettings' | 'closeSettings' | 'cancelSettingsTrip' | 'onSettingsTripEnded'>

/** Back to where the trip began: the Settings section it left, or the screen under it. Only after Work's page has closed. */
function restore(trip: WorkSettingsTrip, focusView: () => void): void {
  if (!trip.workBefore) {
    setWorkActive(false)
  }

  if (trip.returnTo.pane) {
    requestMatrixSettings(trip.returnTo.pane)
  } else if (trip.workBefore) {
    focusView()
  }
}

/**
 * Work's own pages, as the Work page sees them (plan slice 4, mockup st-11; REQ-SETTINGS-STREAMLINE-01 S2).
 *
 * - `request` runtimes (the guest answers close requests): the host bar shows on any of Work's Settings routes, however the
 *   person got there. Back (and Escape while focus is in the bar) asks the guest's own Settings dialog to close by its own
 *   rules; it may decline while one of its editors is open, and then the Work view gets focus. Main owns the trip and reports
 *   how it ended; the window returns to the trip's `returnTo` only on `closed`. Leaving Work through the rail cancels the
 *   trip in main (`cancelSettingsTrip`), because the guest stays mounted behind the other screen.
 * - `legacy` runtimes (Work 0.1.31): the Back shows only on a trip Atum started, while the view is on one of its Settings
 *   routes; it steps the view back inside T3's history (`leaveSettings`) and returns at once to the trip's origin: the
 *   Settings section it left, or the screen with no sheet when it left none (`pane: null`).
 */
export function useWorkSettingsTrip(
  bridge: TripBridge,
  projection: Pick<MatrixWorkProjection, 'settingsRoute' | 'settingsExit' | 'view'>,
  active: boolean,
  focusView: () => void = () => {}
): { shown: boolean; exit: 'request' | 'legacy'; trip: WorkSettingsTrip | null; back(): void } {
  const trip = useStore($workSettingsTrip)
  const onRoute = projection.settingsRoute === true
  const usable = active && projection.view === 'ready'
  const exit = projection.settingsExit === 'request' && bridge.closeSettings ? 'request' : 'legacy'
  // The trip's serial once the view reported its Settings route, so a later "off" means the person left those pages (legacy).
  const reached = useRef<number | undefined>(undefined)
  const focus = useRef(focusView)

  focus.current = focusView

  useEffect(() => {
    if (!trip) {return}

    if (!active) {
      // The rail left Work; the guest stays mounted, so main must forget the trip too or a later Back would restore it.
      void Promise.resolve(bridge.cancelSettingsTrip?.(trip.serial)).catch(() => false)
      endWorkSettingsTrip()
    } else if (projection.view === 'off' || projection.view === 'unavailable') {
      endWorkSettingsTrip()
    }
  }, [active, bridge, projection.view, trip])

  useEffect(() => {
    if (!trip || exit !== 'legacy') {return}

    if (onRoute) {
      reached.current = trip.serial
    } else if (reached.current === trip.serial) {
      endWorkSettingsTrip()
    }
  }, [exit, onRoute, trip])

  // Main's word on how a trip ended. Only the guest's own finished close restores; `left` and `cancelled` restore nothing.
  useEffect(() => bridge.onSettingsTripEnded?.(({ outcome, serial }) => {
    const current = $workSettingsTrip.get()

    if (current?.serial !== serial) {return}

    endWorkSettingsTrip()

    if (outcome === 'closed') {restore(current, () => focus.current())}
  }), [bridge])

  return {
    shown: usable && onRoute && (exit === 'request' || Boolean(trip)),
    exit,
    trip,
    back: () => {
      if (exit === 'request' && bridge.closeSettings) {
        void bridge.closeSettings().catch(() => 'absent' as const).then(answer => {
          // `closing` with a trip waits for main's `closed`; otherwise T3 returns to its own thread, or a layer declined.
          if (answer !== 'closing' || !$workSettingsTrip.get()) {focus.current()}
        })

        return
      }

      const current = $workSettingsTrip.get()

      endWorkSettingsTrip()
      void Promise.resolve(bridge.leaveSettings?.()).catch(() => false)

      // The trip's own origin: a Settings section only when it left one; `pane: null` (the chat model picker, an assistant
      // card) returns to that screen with no sheet (Sol R1 P1-3).
      if (current) {
        restore(current, () => focus.current())

        return
      }

      setWorkActive(false)
      requestMatrixSettings('work')
    }
  }
}

/** Older guests do not supply a native Back control. Name the actual destination, including a return to chat. */
type WorkBackProps = { onBack(): void; trip: WorkSettingsTrip | null }

export function WorkSettingsBack({ onBack, trip }: WorkBackProps) {
  const copy = useSettingsIndexCopy()
  const pane = trip?.returnTo.pane
  const label = pane === 'work' ? copy.workSettingsBack : pane ? copy.sections[resolveSettingsSection(pane)] : copy.workFrameBack
  const aria = pane === 'work' ? copy.workSettingsBackAria : pane ? copy.workFrameBackAria(label) : label

  return (
    <nav
      aria-label={aria}
      className="absolute inset-x-0 top-0 flex h-11 items-center border-b border-(--atum-line) bg-(--atum-main-bg) px-4 text-(length:--atum-t-control)"
      data-atum-work-settings-trip
    >
      <button
        aria-label={aria}
        className="flex h-7 items-center gap-1.5 rounded-(--atum-r-control) px-2 text-(--atum-ink-muted) transition-colors hover:bg-(--atum-hover) hover:text-(--atum-ink)"
        onClick={onBack}
        type="button"
      >
        <ArrowLeft aria-hidden className="size-4" strokeWidth={1.8} />
        <span>{label}</span>
      </button>
    </nav>
  )
}

/**
 * The host frame above Work's own pages (S2, `request` runtimes): `← {where Back goes}   Settings / Work / Work preferences`.
 * One fixed row, the same height and place as the legacy Back. Escape while focus is in the bar is Back; Escape inside the
 * Work view stays T3's own.
 */
export function WorkPreferencesFrame({ onBack, trip }: WorkBackProps) {
  const copy = useSettingsIndexCopy()
  const pane = trip?.returnTo.pane
  const where = pane ? copy.sections[resolveSettingsSection(pane)] : copy.workFrameBack
  const providerTrip = pane === 'aiPlans' || pane === null
  const page = providerTrip ? copy.workPages.providers : copy.workPreferences

  return (
    <nav
      aria-label={page}
      className="absolute inset-x-0 top-0 flex h-11 items-center gap-3 border-b border-(--atum-line) bg-(--atum-main-bg) px-4 text-(length:--atum-t-control)"
      data-atum-work-preferences-frame
      data-atum-work-settings-trip
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          onBack()
        }
      }}
    >
      <button
        aria-label={pane ? copy.workFrameBackAria(where) : copy.workFrameBack}
        className="flex h-7 shrink-0 items-center gap-1.5 rounded-(--atum-r-control) px-2 text-(--atum-ink-muted) transition-colors hover:bg-(--atum-hover) hover:text-(--atum-ink)"
        data-atum-work-frame-back
        onClick={onBack}
        type="button"
      >
        <ArrowLeft aria-hidden className="size-4" strokeWidth={1.8} />
        <span>{where}</span>
      </button>
      <ol aria-label={copy.workFrameWhere} className="ml-auto flex min-w-0 items-center gap-1.5 truncate text-(--atum-ink-muted)">
        <li>{copy.title}</li>
        <li aria-hidden>/</li>
        <li>{providerTrip ? copy.sections.connections : copy.sections.work}</li>
        <li aria-hidden>/</li>
        <li aria-current="page" className="truncate text-(--atum-ink)">{page}</li>
      </ol>
    </nav>
  )
}
