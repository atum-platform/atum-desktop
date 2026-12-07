import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { useEffect } from 'react'

import { $firstRunAccountVersion } from '@/app/connections/first-run-controller'
import { invalidateAgentPlansFreshness } from '@/matrix/agent-plans-store'
import { $workSettingsTrip, endWorkSettingsTrip } from '@/matrix/settings-requests'

import type { MatrixWorkBridge, MatrixWorkProjection } from '../../../shared/matrix-work'

/** Main's projection of Work on this Mac. `undefined`: not read yet; `null`: no Work for this account here. */
export const $work = atom<MatrixWorkProjection | null | undefined>(undefined)

/** Increments whenever main pushes `matrix:work:bootstrap-updated` invalidation. */
export const $workBootstrapRevision = atom(0)

/** The Work page is the rail's current place. */
export const $workActive = atom(false)

/**
 * Follow main's projection. Returns the unsubscribe. A bridge that is missing or whose read fails means
 * Work is not on this build: the rail draws no entry (gated like the other rail places).
 */
export function connectWorkBridge(bridge: MatrixWorkBridge | undefined): () => void {
  if (!bridge) {
    $work.set(null)

    return () => {}
  }

  let live = true
  let receivedUpdate = false

  const unsubscribe = bridge.subscribe(projection => {
    if (live) {
      receivedUpdate = true
      $work.set(projection)
    }
  })

  // Leaving Work any way (the rail, another conversation, Work going away) ends a trip into Work's own pages, in main too.
  // This lives here, not only in the Work screen: on a cold start the screen is unmounted with the rail before Work's guest
  // exists, so it never sees itself go inactive, and main would still open the trip's page later (Sol R1 P1-1).
  const unlistenActive = $workActive.listen(active => {
    const trip = $workSettingsTrip.get()

    if (active || !trip || !live) {return}

    endWorkSettingsTrip()
    void Promise.resolve(bridge.cancelSettingsTrip?.(trip.serial)).catch(() => false)
  })

  const unsubscribeBootstrap = bridge.onBootstrapUpdated?.(event => {
    if (live) {
      invalidateAgentPlansFreshness(event.principals)
      $workBootstrapRevision.set($workBootstrapRevision.get() + 1)
    }
  })

  bridge.read().then(
    projection => {
      if (live && !receivedUpdate) {
        $work.set(projection)
      }
    },
    () => {
      if (live && !receivedUpdate) {
        $work.set(null)
      }
    }
  )

  return () => {
    live = false
    unsubscribe()
    unlistenActive()
    unsubscribeBootstrap?.()
  }
}

/** The current rail destination controls whether the retained Work guest is visible. */
export function setWorkActive(active: boolean): void {
  $workActive.set(active)
}

/** The rail draws Work only while main says this account has it. */
export function workOnRail(projection: MatrixWorkProjection | null | undefined): boolean {
  return Boolean(projection)
}

/**
 * The longest the window holds a true first-ever cold chip (when no durable SWR face exists)
 * waiting for Work's providers before surfacing the model/retry state (Slice 2: capped at 4 s).
 */
export const WORK_PLANS_GRACE_MS = 4_000

/**
 * Work's plan facts can be shown: there is no Work here, it is off or could not start, or its
 * providers have answered. Only a Work known to be starting holds them back: before its providers
 * answer, a plan read carries no plans, so a chip would name the Atum fallback and warn that the
 * plan cannot answer (owner 2026-11-29: the launch blip). An unread projection (`undefined`) is
 * answered within milliseconds and holds nothing. An older main without `plansReady` settles when
 * the view is ready.
 */
export function workPlansSettled(projection: MatrixWorkProjection | null | undefined): boolean {
  if (!projection || projection.view === 'off' || projection.view === 'unavailable') {
    return true
  }

  return projection.plansReady ?? projection.view === 'ready'
}

/** Set once the current account's grace has run out, so every surface stops waiting together. */
const $workPlansGraceOver = atom(false)
let graceTimer: ReturnType<typeof setTimeout> | undefined

function resetWorkPlansGrace(): void {
  clearTimeout(graceTimer)
  graceTimer = undefined
  $workPlansGraceOver.set(false)
}

$firstRunAccountVersion.listen(resetWorkPlansGrace)

/** `workPlansSettled`, or the grace (from the first surface that asks) has run out. */
export function useWorkPlansSettled(): boolean {
  const settled = workPlansSettled(useStore($work))
  const graceOver = useStore($workPlansGraceOver)
  const accountVersion = useStore($firstRunAccountVersion)

  useEffect(() => {
    if (settled || graceOver || graceTimer) {
      return
    }

    graceTimer = setTimeout(() => $workPlansGraceOver.set(true), WORK_PLANS_GRACE_MS)
  }, [accountVersion, graceOver, settled])

  return settled || graceOver
}

export function resetWorkStoreForTests(): void {
  $work.set(undefined)
  $workActive.set(false)
  $workBootstrapRevision.set(0)
  resetWorkPlansGrace()
}
