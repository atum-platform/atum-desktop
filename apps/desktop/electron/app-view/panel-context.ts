/**
 * What one app view may say about the page on screen (`atum.panel-context/1`).
 *
 * The controller answers a single question, freshly, every time: which shareable page is showing
 * right now, if any. This module turns that answer into one opaque revision, and lets the page add
 * the item open on it. Any doubt (a navigation, a hidden view, another room, an expired grant)
 * changes the answer, which drops the revision, the page's nonce and its focus together: nothing
 * said about an earlier page can survive into a later one, not even a second visit to the same URL.
 */
import {
  APP_PANEL_GUEST_PROFILE,
  type AppPanelContext,
  type AppPanelContextContent,
  type AppPanelEntity,
  parseAppPanelContextContent,
  parseAppPanelGuestContext
} from '../../shared/app-panel-context'
import type { AppViewPanelContext } from '../../shared/app-view/ipc'

/** At most four new items a second; a change of item clears the old one at once. */
export const PANEL_CONTEXT_FOCUS_MS = 250
/** Far above any page that debounces, and low enough that a hostile one costs nothing. */
const MAX_MESSAGES_PER_SECOND = 40

export interface PanelContextPage {
  /** Account, room, app version, view and navigation: a different value is a different visit. */
  visit: string
  appId: string
  routeId: string
  /** Present only when the pathname may leave this device. */
  path?: string
}

/** The page behind the pill the person saw, resolved by main at the moment of sending. */
export interface AppViewPanelContextSnapshot {
  app: string
  appId: string
  accountKey: string
  generation: number
  roomId: string
  context: AppPanelContext
}

export interface PanelContextTracker {
  /** Re-ask which page is showing. Idempotent; safe to call from any lifecycle event. */
  sync: () => void
  hello: () => void
  /** One page message, untrusted. */
  guest: (message: unknown) => void
  /** The page's own preload refused a message of this generation. */
  refuse: (nonce: unknown) => void
  /** The exact context behind the pill the person saw, or nothing. */
  snapshot: (revision: string) => { appId: string; context: AppPanelContext } | null
}

export function createPanelContextTracker(deps: {
  page: () => PanelContextPage | null
  /** The page can take part (signed v2 launch with a host embed). */
  interactive: () => boolean
  publish: (state: AppViewPanelContext | null) => void
  sendReady: (message: { profile: string; type: 'context-ready'; nonce: string }) => void
  now: () => number
  randomId: () => string
}): PanelContextTracker {
  let page: PanelContextPage | null = null
  let nonce: string | null = null
  let revision: string | null = null
  let focus: AppPanelEntity | null = null
  let pending: { entity: AppPanelEntity; timer: ReturnType<typeof setTimeout> } | null = null
  let focusedAt = -Infinity
  let budget = { from: -Infinity, used: 0 }

  const content = (of: PanelContextPage, entity: AppPanelEntity | null): AppPanelContextContent | null =>
    parseAppPanelContextContent({
      v: 1,
      app_id: of.appId,
      surface: 'panel',
      route_id: of.routeId,
      ...(of.path === undefined ? {} : { path: of.path }),
      ...(entity ? { entity } : {})
    })

  const announce = () => {
    revision = page ? deps.randomId() : null
    deps.publish(
      page && revision ? { revision, routeId: page.routeId, ...(focus?.label ? { label: focus.label } : {}) } : null
    )
  }

  const dropPending = () => {
    if (pending) {
      clearTimeout(pending.timer)
      pending = null
    }
  }

  const clearFocus = () => {
    dropPending()

    if (focus) {
      focus = null
      announce()
    }
  }

  const applyFocus = (entity: AppPanelEntity) => {
    focus = entity
    focusedAt = deps.now()
    announce()
  }

  const sendReady = () => {
    if (nonce && deps.interactive()) {
      deps.sendReady({ profile: APP_PANEL_GUEST_PROFILE, type: 'context-ready', nonce })
    }
  }

  const sync = () => {
    const next = deps.page()

    if (
      page === next ||
      (page && next && page.visit === next.visit && page.appId === next.appId && page.routeId === next.routeId && page.path === next.path)
    ) {
      return
    }

    dropPending()
    focus = null
    focusedAt = -Infinity
    page = next && content(next, null) ? next : null
    const wasShown = revision !== null
    nonce = page ? deps.randomId() : null

    if (page || wasShown) {
      announce()
    }

    sendReady()
  }

  /** False once a page has spent this second's messages. */
  const withinBudget = () => {
    const at = deps.now()

    if (at - budget.from >= 1_000) {
      budget = { from: at, used: 0 }
    }

    return ++budget.used <= MAX_MESSAGES_PER_SECOND
  }

  return {
    sync,
    hello() {
      sync()

      if (withinBudget()) {
        sendReady()
      }
    },
    refuse(value) {
      sync()

      if (nonce !== null && value === nonce) {
        clearFocus()
      }
    },
    guest(value) {
      sync()

      // An earlier generation, or another sender: not this page's to change.
      if (!page || !nonce || !deps.interactive() || (value as { nonce?: unknown } | null)?.nonce !== nonce) {
        return
      }

      const message = withinBudget() ? parseAppPanelGuestContext(value) : null
      const entity = message?.context.entity

      // An overflowing or malformed update, another path, an unshareable page and an explicit clear
      // all end the same way: whatever was open before is no longer claimed.
      if (!message || !entity || page.path === undefined || message.context.path !== page.path || !content(page, entity)) {
        clearFocus()

        return
      }

      if (focus && focus.kind === entity.kind && focus.id === entity.id && focus.label === entity.label) {
        dropPending()

        return
      }

      if (pending) {
        pending.entity = entity

        return
      }

      if (!focus && deps.now() - focusedAt >= PANEL_CONTEXT_FOCUS_MS) {
        applyFocus(entity)

        return
      }

      clearFocus()
      const generation = nonce

      const timer = setTimeout(() => {
        const latest = pending
        pending = null
        sync()

        // A sync that changed the page already dropped `pending`; this one still belongs to it.
        if (latest && page && latest.timer === timer && nonce === generation) {
          applyFocus(latest.entity)
        }
      }, PANEL_CONTEXT_FOCUS_MS)

      timer.unref?.()
      pending = { entity, timer }
    },
    snapshot(wanted) {
      sync()
      const value = page && revision !== null && revision === wanted ? content(page, focus) : null

      if (!value) {
        return null
      }

      const { v: _v, app_id: appId, ...context } = value

      return { appId, context }
    }
  }
}
