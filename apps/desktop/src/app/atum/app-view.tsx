import { useStore } from '@nanostores/react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n'
import { AlertCircle, WifiOff, X } from '@/lib/icons'
import { trackAppViewAttachment } from '@/store/app-view-attachment'
import { $appViewOverlayCount, setAppViewRect } from '@/store/app-view-overlay'

import {
  APP_VIEW_FALLBACK_GROUND,
  type AppViewBridge,
  type AppViewError,
  type AppViewNotice,
  type AppViewPanelContext,
  type AppViewState
} from '../../../shared/app-view/ipc'

/**
 * The renderer half of an app view. Main owns the `WebContentsView`; this
 * component owns a host element whose geometry and visibility it reports,
 * and it renders the typed failure states in the tab body. It never sees an
 * origin, a path, or the launch URL.
 */

type Phase =
  | { kind: 'opening' }
  | { kind: 'open'; viewId: string; state: AppViewState['status']; error?: AppViewError; retryAfterMs?: number }
  | { kind: 'failed'; error: AppViewError }

function sameBounds(
  a: { x: number; y: number; width: number; height: number } | null,
  b: { x: number; y: number; width: number; height: number }
): boolean {
  return a !== null && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}

/** A plain opaque colour as `#rrggbb`; translucent, `color-mix()` or unknown values are not a ground. */
function opaqueHex(value: string | null | undefined): string | undefined {
  const text = value?.trim() ?? ''
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text)

  if (hex) {
    const digits = hex[1]!.length === 3 ? [...hex[1]!].map(digit => digit + digit).join('') : hex[1]!

    return `#${digits.toLowerCase()}`
  }

  const match = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(text)

  if (!match || (match[4] !== undefined && Number(match[4]) < 1)) {
    return undefined
  }

  return `#${match.slice(1, 4).map(entry => Math.min(255, Number(entry)).toString(16).padStart(2, '0')).join('')}`
}

/** Atum's own grounds, nearest first; a translucent card is skipped for the ground beneath it. */
const GROUND_TOKENS = ['--app-panel-page-base', '--atum-ground', '--atum-bg', '--ak-ground', '--atum-surface'] as const

/**
 * Always an opaque `#rrggbb` for the view's first paint: the host element's own ground when it is
 * opaque, else the nearest opaque theme token, else Atum's light or dark ground for the tone in
 * force (a look pack's tone first). A translucent `--atum-card` never leaves the view unpainted.
 */
export function hostGround(node: HTMLElement | null): string {
  if (node) {
    const style = getComputedStyle(node)
    const own = opaqueHex(style.backgroundColor)

    if (own) {
      return own
    }

    for (const token of GROUND_TOKENS) {
      const value = opaqueHex(style.getPropertyValue(token) || node.style.getPropertyValue(token))

      if (value) {
        return value
      }
    }
  }

  const toned = node?.closest('.ak-dark, .ak-light, .dark, .light') ?? document.documentElement

  const dark = toned.matches('.ak-dark, .dark')
    || (!toned.matches('.ak-light, .light') && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-color-scheme: dark)').matches)

  return dark ? APP_VIEW_FALLBACK_GROUND.dark : APP_VIEW_FALLBACK_GROUND.light
}

/** A page still opening after this long gets a calm notice and a fresh-launch Retry; it is never killed. */
export const APP_VIEW_SLOW_NOTICE_MS = 8_000

/** A download notice clears itself after this long (or when dismissed); it never blocks the page. */
export const APP_VIEW_DOWNLOAD_NOTICE_MS = 6_000

const APP_VIEW_NOTICES: readonly AppViewNotice[] = ['download_refused', 'download_busy', 'download_failed']

function measure(node: HTMLElement): { x: number; y: number; width: number; height: number } {
  const rect = node.getBoundingClientRect()

  // DIPs on both sides: the window content bounds main clamps against are in
  // CSS pixels from `getBoundingClientRect`; the native Matrix host applies its
  // current CSS-to-DIP zoom. Legacy fixed-scale hosts retain factor 1.
  return {
    x: Math.max(0, Math.round(rect.left)),
    y: Math.max(0, Math.round(rect.top)),
    width: Math.max(0, Math.round(rect.width)),
    height: Math.max(0, Math.round(rect.height))
  }
}

/** The corner radius of the side panel's card this view fills, in CSS pixels; 0 where the card is square. */
function hostCornerRadius(node: HTMLElement): number {
  if (node.closest('[data-atum-full-frame="true"], [data-atum-drawer="true"]')) {
    return 0
  }

  const card = node.closest<HTMLElement>('[data-app-bot-panel]')
  const radius = card ? Number.parseFloat(getComputedStyle(card).borderBottomLeftRadius) : 0

  return Number.isFinite(radius) ? Math.max(0, radius) : 0
}

export function AtumAppView({
  app,
  bridge: injectedBridge,
  hidden = false,
  obstructed = false,
  fresh = false,
  navigationRevision = 0,
  onConnect,
  linkRecovery,
  routeId,
  startParam,
  purpose,
  onNavigation,
  onLoadingChange,
  onPanelContext,
  background,
  panelPresentation: panelCopy
}: {
  app: string
  /** Matrix supplies its own narrow capability; Atum retains the preload fallback. */
  bridge?: AppViewBridge
  hidden?: boolean
  /** Temporary overlay/drawer occlusion while the host stays open: detaches via overlayActive without destroying. */
  obstructed?: boolean
  /** Ask main for a distinct opening (panel Reload while pending/error, or explicit fresh reopen). */
  fresh?: boolean
  /** Monotonic panel navigation counter: lets a mounted view re-launch the same route or switch routes in place. */
  navigationRevision?: number
  /** Opens the connect card for `not_linked` / `unlinked`; the view itself never navigates to a login. */
  onConnect?: () => void
  linkRecovery?: { label: string; message: string }
  routeId: string
  /** A Bot API route button's opaque start parameter; main decides whether it may be used. */
  startParam?: string
  /** `manage`: an Account or Settings row's page, which main opens through a signed launch only. */
  purpose?: 'manage'
  onNavigation?: (state: AppViewState) => void
  /** The page is opening or reloading; the panel draws its progress line above the native view. */
  onLoadingChange?: (loading: boolean) => void
  /** The page main says a message may name, or null the moment that stops being true. */
  onPanelContext?: (context: (AppViewPanelContext & { viewId: string }) | null) => void
  /** The app's declared page ground (`#rrggbb`); else the host element's own ground. */
  background?: string
  /** Inside the app side panel: host-drawn states (one glyph, one line, one action) with its copy. */
  panelPresentation?: { failed: string; offline: string; slow?: string; retry?: string; failedRetry?: string }
}) {
  const { locale, t } = useI18n()
  // Presentation read at open time only: a theme or language change never reopens a page.
  const presentation = useRef({ background, locale })
  presentation.current = { background, locale }
  const panelPresentation = Boolean(panelCopy)
  const panelHidden = panelPresentation && hidden
  const navigationCallback = useRef(onNavigation)
  navigationCallback.current = onNavigation
  const contextCallback = useRef(onPanelContext)
  contextCallback.current = onPanelContext
  const [offline, setOffline] = useState(panelPresentation && !navigator.onLine)
  useEffect(() => {
    if (!panelPresentation) {return}
    const onOffline = () => setOffline(true)

    const onOnline = () => {
      setOffline(false)
      setPhase({ kind: 'opening' })
      setAttempt(value => value + 1)
    }

    window.addEventListener('offline', onOffline)
    window.addEventListener('online', onOnline)

    return () => {
      window.removeEventListener('offline', onOffline)
      window.removeEventListener('online', onOnline)
    }
  }, [panelPresentation])
  const hostRef = useRef<HTMLDivElement>(null)
  const [phase, setPhase] = useState<Phase>({ kind: 'opening' })
  /** The latest download outcome for the held view; `serial` restarts the auto-clear on a repeat. */
  const [notice, setNotice] = useState<{ type: AppViewNotice; serial: number } | null>(null)
  /**
   * Bumped to reopen from scratch. A view is bound to the manifest it opened
   * under, so when the app's declared reach or version changes, reloading the
   * same view can only ever return the same refusal — recovery has to be a
   * new view, not a new attempt at the old one.
   */
  const [attempt, setAttempt] = useState(0)
  const overlayCount = useStore($appViewOverlayCount)
  const [intersecting, setIntersecting] = useState(true)
  const lastBounds = useRef<{ x: number; y: number; width: number; height: number } | null>(null)
  const lastRadius = useRef(0)
  /** The navigation main was last asked for; a view coming back for another page waits for that request. */
  const [requestedRevision, setRequestedRevision] = useState(navigationRevision)
  const shown = useRef(false)
  /** The latest opening's outcome (its adopted view id, or null), and the view this component holds. */
  const latestOpen = useRef<Promise<string | null> | null>(null)
  const adoptedView = useRef<string | null>(null)
  const adoptedBridge = useRef<AppViewBridge | undefined>(undefined)
  const adoptedApp = useRef<string | null>(null)
  const initialOpenSent = useRef(false)
  const handledAttempt = useRef(0)
  const mounted = useRef(true)
  const viewId = phase.kind === 'open' ? phase.viewId : null
  const failed = panelPresentation && (phase.kind === 'failed' || (phase.kind === 'open' && phase.state === 'error'))
  const bridge = injectedBridge ?? window.hermesDesktop?.appView

  // Destroy the held native view immediately on true unmount (goHome, panel close, version/app change).
  useEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false
      const held = adoptedView.current
      const heldBridge = adoptedBridge.current
      adoptedView.current = null
      adoptedBridge.current = undefined
      adoptedApp.current = null

      if (held && heldBridge) {
        void heldBridge.close(held)
      }
    }
  }, [])

  useEffect(() => {
    const prevView = adoptedView.current
    const prevBridge = adoptedBridge.current
    const prevApp = adoptedApp.current

    // A hidden panel view is never parked: destroy immediately and reopen with a fresh launch when shown again.
    if (panelHidden) {
      initialOpenSent.current = false

      if (prevView && prevBridge) {
        adoptedView.current = null
        adoptedBridge.current = undefined
        adoptedApp.current = null
        void prevBridge.close(prevView)
      }

      setPhase({ kind: 'opening' })

      return
    }

    if (!bridge) {
      if (prevView && prevBridge) {
        adoptedView.current = null
        adoptedBridge.current = undefined
        adoptedApp.current = null
        void prevBridge.close(prevView)
      }

      setPhase({ kind: 'failed', error: 'account_unavailable' })

      return
    }

    setRequestedRevision(navigationRevision)
    const retryFresh = attempt !== handledAttempt.current
    handledAttempt.current = attempt
    const ownerChanged = (prevBridge !== undefined && prevBridge !== bridge) || (prevApp !== null && prevApp !== app)
    // Every initial mount (e.g. reopening after goHome or panel close) passes fresh: true so main
    // supersedes any still-pending opening from a departing mount instead of sharing one viewId.
    const mountFresh = !initialOpenSent.current
    initialOpenSent.current = true
    const requestFresh = mountFresh || ownerChanged || retryFresh || fresh

    const sameOwner = prevView !== null && prevBridge === bridge && prevApp === app

    // Close the prior view before opening only when changing app/bridge or on an explicit fresh reopen.
    // Non-fresh route / startParam / revision updates keep the live container mounted for reuse in main.
    if (prevView !== null && (!sameOwner || requestFresh)) {
      adoptedView.current = null
      adoptedBridge.current = undefined
      adoptedApp.current = null
      void prevBridge?.close(prevView)
    }

    const reusingView = sameOwner && !requestFresh ? prevView : null
    let active = true
    let opened: string | null = reusingView
    let stateReceived = false
    // Main starts navigating a cold-created view before its open reply returns, so a typed state
    // (a session-free or connection refusal from a cached manifest) can arrive while this opening
    // has not adopted the view id yet. Hold the latest lifecycle state per view id until the reply
    // arrives, then replay only the adopted view's; a superseded opening (`active` false) drops it.
    let replied = false
    const early = new Map<string, AppViewState>()

    if (reusingView) {
      setPhase({ kind: 'open', viewId: reusingView, state: 'launching' })
    } else {
      setPhase({ kind: 'opening' })
    }

    const stopState = bridge.onState(state => {
      if (!active) {
        return
      }

      if (state.viewId !== opened) {
        if (!replied && state.notice === undefined && state.panelContext === undefined) {
          const held = early.get(state.viewId)

          // A destroyed event never erases a typed refusal held for the same view.
          if (!(state.status === 'destroyed' && held?.status === 'error')) {
            early.set(state.viewId, state)
          }
        }

        return
      }

      // A notice is a one-off outcome, never a lifecycle or navigation change.
      if (state.notice !== undefined) {
        const type = state.notice

        if (APP_VIEW_NOTICES.includes(type)) {
          setNotice(current => ({ type, serial: (current?.serial ?? 0) + 1 }))
        }

        return
      }

      // Likewise what the page may be called in the chat: main says it, and takes it back.
      if (state.panelContext !== undefined) {
        contextCallback.current?.(state.panelContext && { ...state.panelContext, viewId: state.viewId })

        return
      }

      if (state.status !== 'ready') {
        contextCallback.current?.(null)
      }

      // Preserve a typed refusal/error state (e.g. policy_mismatch or crash) if a destroyed event arrives.
      if (state.status === 'destroyed') {
        setPhase(current =>
          current.kind === 'open' && current.viewId === state.viewId && current.state !== 'error'
            ? { kind: 'open', viewId: state.viewId, state: 'destroyed' }
            : current
        )

        return
      }

      stateReceived = true
      navigationCallback.current?.(state)
      setPhase(current =>
        current.kind === 'open' && current.viewId === state.viewId
          ? {
              kind: 'open',
              viewId: state.viewId,
              state: state.status,
              error: state.error,
              retryAfterMs: state.retryAfterMs
            }
          : current
      )
    })

    const ground = presentation.current.background ?? hostGround(hostRef.current)

    // A superseded opening's view is released only once every newer opening has answered, and
    // never when one of them adopted that same view: Try again can fire while this open is still
    // waiting on main, and the retry's view must not be closed by this callback.
    const release = async (released: string, own: Promise<string | null>, ownBridge: AppViewBridge) => {
      let latest = latestOpen.current

      while (latest && latest !== own) {
        await latest

        if (latestOpen.current === latest) {
          break
        }

        latest = latestOpen.current
      }

      if (!mounted.current || adoptedView.current !== released || adoptedBridge.current !== ownBridge) {
        void ownBridge.close(released)
      }
    }

    const outcome: Promise<string | null> = bridge
      .open({
        app,
        route_id: routeId,
        ...(panelPresentation ? { panelNavigation: true } : {}),
        ...(startParam ? { start_param: startParam } : {}),
        ...(purpose ? { purpose } : {}),
        background: ground,
        locale: presentation.current.locale,
        // Every explicit reopen (Try again, Retry, back online, or panel Reload while pending/error)
        // is a distinct opening in main, never a join against a pending view.
        ...(requestFresh ? { fresh: true } : {})
      })
      .then(result => {
        replied = true
        const pending = 'viewId' in result ? early.get(result.viewId) : undefined
        early.clear()

        if (!active) {
          if ('viewId' in result) {
            void release(result.viewId, outcome, bridge)
          }

          return null
        }

        if ('error' in result) {
          if (reusingView && adoptedView.current === reusingView && adoptedBridge.current === bridge) {
            adoptedView.current = null
            adoptedBridge.current = undefined
            adoptedApp.current = null
            void bridge.close(reusingView)
          }

          const error = result.error
          setPhase({
            kind: 'failed',
            error:
              error === 'route_unknown' || error === 'app_id_invalid'
                ? 'route_unknown'
                : error === 'account_unavailable'
                  ? 'account_unavailable'
                  : 'temporarily_unavailable'
          })

          return null
        }

        // If main had to cold-create a distinct replacement instead of reusing `reusingView`,
        // close the old id cleanly. When main reused `reusingView`, never close it.
        if (reusingView && result.viewId !== reusingView) {
          void bridge.close(reusingView)
        }

        opened = result.viewId
        adoptedView.current = result.viewId
        adoptedBridge.current = bridge
        adoptedApp.current = app

        if (!reusingView || result.viewId !== reusingView) {
          lastBounds.current = null
          setPhase({ kind: 'open', viewId: result.viewId, state: 'launching' })
        } else if (!stateReceived) {
          setPhase({ kind: 'open', viewId: result.viewId, state: 'launching' })
        }

        // Replay the state main emitted before this reply (a refusal must never stay "opening").
        if (pending) {
          if (pending.status === 'destroyed') {
            setPhase({ kind: 'open', viewId: result.viewId, state: 'destroyed' })
          } else {
            stateReceived = true
            navigationCallback.current?.(pending)
            setPhase({
              kind: 'open',
              viewId: result.viewId,
              state: pending.status,
              error: pending.error,
              retryAfterMs: pending.retryAfterMs
            })
          }
        }

        return result.viewId
      })
      .catch(() => {
        replied = true
        early.clear()

        if (active) {
          if (reusingView && adoptedView.current === reusingView && adoptedBridge.current === bridge) {
            adoptedView.current = null
            adoptedBridge.current = undefined
            adoptedApp.current = null
            void bridge.close(reusingView)
          }

          setPhase({ kind: 'failed', error: 'temporarily_unavailable' })
        }

        return null
      })

    latestOpen.current = outcome

    return () => {
      active = false
      stopState()
      contextCallback.current?.(null)
    }
  }, [app, attempt, bridge, fresh, navigationRevision, panelHidden, panelPresentation, purpose, routeId, startParam])

  const report = useCallback(() => {
    const node = hostRef.current

    if (!node || !bridge || !viewId) {
      return
    }

    const bounds = measure(node)

    // Off screen behind the panel's root tab the host has no box. Main keeps the last real bounds, so
    // the page comes back at its own size.
    if (obstructed && bounds.width === 0 && bounds.height === 0) {
      setAppViewRect(viewId, null)

      return
    }

    setAppViewRect(viewId, hidden || !intersecting ? null : bounds)
    const borderRadius = panelPresentation ? hostCornerRadius(node) : 0

    if (!sameBounds(lastBounds.current, bounds) || lastRadius.current !== borderRadius) {
      lastBounds.current = bounds
      lastRadius.current = borderRadius
      void bridge.setBounds({ viewId, bounds, ...(panelPresentation ? { borderRadius } : {}) })
    }
  }, [bridge, hidden, intersecting, obstructed, panelPresentation, viewId])

  // Geometry, event-driven only: element resize, visibility, window resize, layout and scroll,
  // and the end of a transition or animation. No polling timer.
  useEffect(() => {
    const node = hostRef.current

    if (!node || !viewId) {
      return
    }

    report()
    const observer = new ResizeObserver(() => report())
    observer.observe(node)

    const intersection =
      typeof IntersectionObserver === 'function'
        ? new IntersectionObserver(entries => {
            const rect = node.getBoundingClientRect()

            // No box behind the root tab is the panel's own doing (`obstructed`), not a page scrolled away.
            if (!obstructed || rect.width > 0 || rect.height > 0) {
              setIntersecting(entries.some(entry => entry.isIntersecting))
            }

            report()
          })
        : null

    intersection?.observe(node)
    const onWindow = () => report()
    window.addEventListener('resize', onWindow)
    document.addEventListener('scroll', onWindow, true)
    document.addEventListener('transitionend', onWindow, true)
    document.addEventListener('animationend', onWindow, true)

    return () => {
      observer.disconnect()
      intersection?.disconnect()
      window.removeEventListener('resize', onWindow)
      document.removeEventListener('scroll', onWindow, true)
      document.removeEventListener('transitionend', onWindow, true)
      document.removeEventListener('animationend', onWindow, true)
    }
  }, [obstructed, report, viewId])

  // A layout effect: when an overlay takes the hold, main is asked to detach
  // the native view before the overlay paints, not after.
  useLayoutEffect(() => {
    if (!bridge || !viewId) {
      return
    }

    // Coming back on screen for another page, the view stays off until main has been asked for that
    // page: the one it still holds is never drawn, or named to the chat, on the new page's tab.
    const awaitingPage = !shown.current && requestedRevision !== navigationRevision
    const overlayActive = overlayCount > 0 || obstructed || awaitingPage
    const attached = !hidden && !offline && !failed && intersecting && !overlayActive

    shown.current = attached

    // The view counts as attached until main has answered the request that
    // detaches it: floating surfaces must not return while the native view
    // is still painted.
    if (hidden || !intersecting) {
      setAppViewRect(viewId, null)
    }

    // Main answers the same request with its own withdrawal; the chat does not wait for it.
    if (!attached) {
      contextCallback.current?.(null)
    }

    void trackAppViewAttachment(viewId, attached, () =>
      bridge.setVisibility({ viewId, visible: !hidden && !offline && !failed && intersecting, overlayActive })
    )
  }, [bridge, failed, hidden, intersecting, navigationRevision, obstructed, offline, overlayCount, requestedRevision, viewId])

  // Geometry belongs to the view's lifetime, not each temporary overlay hold.
  useLayoutEffect(
    () => () => {
      if (bridge && viewId) {
        lastBounds.current = null
        shown.current = false
        setAppViewRect(viewId, null)
        void trackAppViewAttachment(viewId, false, () =>
          bridge.setVisibility({ viewId, visible: false, overlayActive: false })
        )
      }
    },
    [bridge, viewId]
  )

  const loading =
    !offline &&
    !(phase.kind === 'failed' || (phase.kind === 'open' && phase.state === 'error')) &&
    (phase.kind === 'opening' || (phase.kind === 'open' && phase.state === 'launching'))

  const loadingCallback = useRef(onLoadingChange)
  loadingCallback.current = onLoadingChange
  useEffect(() => loadingCallback.current?.(loading), [loading])
  useEffect(() => () => loadingCallback.current?.(false), [])

  const [slow, setSlow] = useState(false)

  // A notice belongs to the view that raised it, and clears itself.
  useEffect(() => setNotice(null), [viewId])
  useEffect(() => {
    if (!notice) {
      return
    }

    const timer = window.setTimeout(() => setNotice(null), APP_VIEW_DOWNLOAD_NOTICE_MS)

    return () => window.clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    setSlow(false)

    if (!loading || !panelCopy?.slow) {
      return
    }

    const timer = window.setTimeout(() => setSlow(true), APP_VIEW_SLOW_NOTICE_MS)

    return () => window.clearTimeout(timer)
  }, [attempt, loading, navigationRevision, panelCopy?.slow, routeId, startParam, viewId])

  // A fresh view and a fresh launch; the slow one is closed only now, by the person's choice.
  const reopen = () => {
    setPhase({ kind: 'opening' })
    setAttempt(current => current + 1)
  }

  const retry = () => {
    if (!bridge) {
      return
    }

    // `app_unavailable` is how main reports a manifest that no longer matches
    // what this view opened under. Reloading keeps that view, and its answer,
    // so recovery reopens instead.
    if (reopenToRecover) {
      reopen()

      return
    }

    if (!viewId) {
      return
    }

    setPhase({ kind: 'open', viewId, state: 'launching' })
    void Promise.resolve(bridge.reload(viewId)).then(result => {
      if (result && 'error' in result && result.error === 'app_view_unknown') {
        reopen()
      }
    })
  }

  const error =
    phase.kind === 'failed'
      ? phase.error
      : phase.kind === 'open' && phase.state === 'error'
        ? (phase.error ?? 'load_failed')
        : null

  const copy: Record<AppViewError, string> = {
    not_linked: t.atum.appView.notLinked,
    unlinked: t.atum.appView.unlinked,
    membership_inactive: t.atum.appView.membershipInactive,
    app_unavailable: t.atum.appView.appUnavailable,
    app_version_incompatible: t.atum.appView.versionIncompatible,
    route_unknown: t.atum.appView.invalid,
    route_session_not_required: t.atum.appView.invalid,
    temporarily_unavailable: t.atum.appView.temporarilyUnavailable,
    rate_limited: t.atum.appView.rateLimited,
    security_failure: t.atum.appView.securityFailure,
    navigation_blocked: t.atum.appView.invalid,
    load_failed: t.atum.appView.loadFailed,
    account_unavailable: t.atum.appView.accountUnavailable
  }

  // In the panel every failure reopens the page as a fresh launch (never a reload of a
  // one-time launch URL); standalone views keep their own per-error recovery.
  const reopenToRecover = error === 'app_unavailable' || (panelPresentation && error !== null)

  const retryable =
    error === 'temporarily_unavailable' || error === 'rate_limited' || error === 'load_failed' || reopenToRecover

  const connectable = error === 'not_linked' || error === 'unlinked'

  const noticeCopy: Record<AppViewNotice, string> = {
    download_refused: t.atum.browser.downloadRefused,
    download_busy: t.atum.browser.downloadBusy,
    download_failed: t.atum.browser.downloadFailed
  }

  return (
    <div
      className={hidden ? 'hidden' : 'flex h-full min-h-0 w-full flex-1 flex-col'}
      data-atum-app-view={app}
      data-atum-app-view-route={routeId}
      data-atum-app-view-state={error ? 'error' : phase.kind === 'open' ? phase.state : phase.kind}
    >
      {slow && loading && panelCopy?.slow ? (
        // In the flow above the host, so the native view shrinks beneath it and never covers it.
        <div className="app-panel-slow" data-app-panel-slow role="status">
          <span>{panelCopy.slow}</span>
          <button className="ak-btn ak-btn--sm" onClick={reopen} type="button">
            {panelCopy.retry ?? t.atum.appView.retry}
          </button>
        </div>
      ) : null}
      {notice && !error && !offline ? (
        // In the flow above the host, like the slow line: the native view shrinks beneath it while
        // it shows and is never covered by it.
        <div
          className={
            panelPresentation
              ? 'app-panel-slow'
              : 'flex shrink-0 items-center justify-between gap-2 bg-(--atum-sunk) px-3 py-2 text-xs text-(--atum-ink)'
          }
          data-atum-app-view-notice={notice.type}
          role="status"
        >
          <span>{noticeCopy[notice.type]}</span>
          <button
            aria-label={t.notifications.dismiss}
            className="atum-icon-btn size-6 shrink-0 rounded-[0.375rem]"
            data-icon-only
            onClick={() => setNotice(null)}
            type="button"
          >
            <X aria-hidden className="size-3.5" />
          </button>
        </div>
      ) : null}
      <div className="relative min-h-0 flex-1 bg-(--atum-card)" ref={hostRef}>
        {offline && panelCopy && (
          <div className="app-panel-state absolute inset-0" data-app-panel-state role="status">
            <WifiOff aria-hidden className="ak-icon" />
            <p>{panelCopy.offline}</p>
          </div>
        )}
        {loading ? (
          // The panel's progress line lives in its header, above the native view's bounds.
          <div
            className={
              panelPresentation
                ? 'sr-only'
                : 'absolute inset-0 flex items-center justify-center text-[length:var(--atum-t-ui)] text-(--atum-ink-muted)'
            }
            role="status"
          >
            <span>{t.atum.appView.loading}</span>
          </div>
        ) : null}
        {!offline && error && panelCopy ? (
          // One action only: a page that needs the account offers the link, anything else Retry.
          <div className="app-panel-state absolute inset-0" data-app-panel-state role="alert">
            {connectable && linkRecovery ? null : <AlertCircle aria-hidden className="ak-icon" />}
            <p>{connectable && linkRecovery ? linkRecovery.message : panelCopy.failed}</p>
            {connectable && onConnect ? (
              <button className="ak-btn ak-btn--primary app-panel-primary" onClick={onConnect} type="button">
                {linkRecovery?.label ?? (error === 'unlinked' ? t.atum.appView.reconnect : t.atum.appView.connect)}
              </button>
            ) : viewId || reopenToRecover ? (
              <button className="ak-btn ak-btn--sm" onClick={retry} type="button">
                {panelCopy.failedRetry ?? t.atum.appView.retry}
              </button>
            ) : null}
          </div>
        ) : !offline && error ? (
          <div
            className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center"
            role="alert"
          >
            <p className="max-w-sm text-[length:var(--atum-t-ui)] text-(--atum-ink)">
              {connectable && linkRecovery ? linkRecovery.message : copy[error]}
            </p>
            {connectable && onConnect ? (
              <Button onClick={onConnect} size="sm" variant="secondary">
                {linkRecovery?.label ?? (error === 'unlinked' ? t.atum.appView.reconnect : t.atum.appView.connect)}
              </Button>
            ) : null}
            {retryable && (viewId || reopenToRecover) ? (
              <Button onClick={retry} size="sm" variant="secondary">
                {t.atum.appView.retry}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}
