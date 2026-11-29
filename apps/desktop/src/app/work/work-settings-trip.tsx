import { useStore } from '@nanostores/react'
import { useEffect, useRef } from 'react'

import { ArrowLeft } from '@/lib/icons'
import { useSettingsIndexCopy } from '@/matrix/settings-index-copy'
import { $workSettingsTrip, endWorkSettingsTrip, requestMatrixSettings } from '@/matrix/settings-requests'

import type { MatrixWorkBridge, MatrixWorkProjection } from '../../../shared/matrix-work'

import { setWorkActive } from './store'

/**
 * The Settings trip into Work's own pages (plan slice 4, mockup st-11), as the Work page sees it. The Back shows while
 * the trip is open, the page is on screen and the view is still on one of its Settings routes. Back steps the view to the
 * thread it showed before (main does it inside T3's own history) and reopens Settings › Work over the screen the person
 * came from. Leaving Work, Work going away or the view leaving its Settings pages any other way ends the trip.
 */
export function useWorkSettingsTrip(
  bridge: Pick<MatrixWorkBridge, 'leaveSettings'>,
  projection: Pick<MatrixWorkProjection, 'settingsRoute' | 'view'>,
  active: boolean
): { shown: boolean; back(): void } {
  const trip = useStore($workSettingsTrip)
  const onRoute = projection.settingsRoute === true
  const usable = active && projection.view === 'ready'
  // The trip's serial once the view reported its Settings route, so a later "off" means the person left those pages.
  const reached = useRef<number | undefined>(undefined)

  useEffect(() => {
    if (trip && (!active || projection.view === 'off' || projection.view === 'unavailable')) {
      endWorkSettingsTrip()
    }
  }, [active, projection.view, trip])

  useEffect(() => {
    if (!trip) {return}

    if (onRoute) {
      reached.current = trip.serial
    } else if (reached.current === trip.serial) {
      endWorkSettingsTrip()
    }
  }, [onRoute, trip])

  return {
    shown: Boolean(trip) && usable && onRoute,
    back: () => {
      const current = $workSettingsTrip.get()

      endWorkSettingsTrip()
      void Promise.resolve(bridge.leaveSettings?.()).catch(() => false)

      if (!current?.workBefore) {
        setWorkActive(false)
      }

      requestMatrixSettings('work')
    }
  }
}

/** The trip's one control: "← Work settings", drawn like a Workplace side trip's way back. */
export function WorkSettingsBack({ onBack }: { onBack(): void }) {
  const copy = useSettingsIndexCopy()

  return (
    <nav
      aria-label={copy.workSettingsBackAria}
      className="absolute inset-x-0 top-0 flex h-11 items-center border-b border-(--atum-line) bg-(--atum-main-bg) px-4 text-(length:--atum-t-control)"
      data-atum-work-settings-trip
    >
      <button
        aria-label={copy.workSettingsBackAria}
        className="flex h-7 items-center gap-1.5 rounded-(--atum-r-control) px-2 text-(--atum-ink-muted) transition-colors hover:bg-(--atum-hover) hover:text-(--atum-ink)"
        onClick={onBack}
        type="button"
      >
        <ArrowLeft aria-hidden className="size-4" strokeWidth={1.8} />
        <span>{copy.workSettingsBack}</span>
      </button>
    </nav>
  )
}
