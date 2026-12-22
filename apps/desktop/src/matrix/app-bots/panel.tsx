import './panel.css'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { AppCatalogAvatar } from '@/app/atum/app-catalog-presentation'
import { AtumAppView } from '@/app/atum/app-view'
import { Button } from '@/components/ui/button'
import { NoticeBand } from '@/components/ui/error-state'
import { Tip } from '@/components/ui/tooltip'
import { VerifiedMark } from '@/components/verified-mark'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useI18n } from '@/i18n'
import { appSurfaceIcon } from '@/lib/atum-app-surface-icons'
import { Check, ChevronLeft, ChevronRight, ExternalLink, RefreshCw } from '@/lib/icons'
import { formatCombo, IS_MAC, isEditableTarget } from '@/lib/keybinds/combo'
import { cn } from '@/lib/utils'

import { appAboutShown, type AppDescriptor, appLocalizedCopy } from '../../../shared/app-catalog'
import { appManageRouteIds } from '../../../shared/app-manage'
import type { AppPanelContextIntent } from '../../../shared/app-panel-context'
import type { AppViewPanelContext, AppViewState } from '../../../shared/app-view/ipc'
import { requiresPlatformConnection } from '../../../shared/app-view/protocol'
import type { MatrixAppMenu, MatrixSnapshot } from '../../../shared/matrix'
import { matrixDisplayMode } from '../../../shared/matrix-display-preferences'
import { appVerificationTier } from '../../../shared/verification'
import { useAppCopy } from '../app-copy'

import { AppConversationSection, type AppPanelConversation } from './conversation-section'
import {
  AppAboutScreen,
  AppAccountScreen,
  AppManageHome,
  AppPermissionsScreen,
  type ManageRouteRow,
  type ManageScreen,
  useAppManage,
  useManageFocus
} from './manage-sections'
import type { AppPagePurpose, AppPageRoute, AppPanelPages } from './page-tabs'
import { manageCopy, panelCopy } from './panel-copy'
import { resolveAppPanelLook } from './panel-look'
import type { AppBotRouteRequest } from './route-request'
import { appBotSetupMounted } from './setup-reach'

/** How long "Opened in browser" stays beside the menu that did it. */
const OPENED_NOTICE_MS = 2_400

/** The page the app's one native view holds, and how it was last launched. */
interface HeldPage {
  routeId: string | null
  revision: number
  fresh: boolean
  /** A bot message's route button may carry a start parameter for the page it opens; it belongs to
   * that one opening only, never to a page the person picks afterwards. */
  startParam?: string
}

/**
 * The panel of an app's chat, inside the workbench: the app's root tab (its home, with Atum's Account,
 * Settings, Conversation and About screens) and the app page of whichever page tab is selected.
 *
 * Main keeps one live view per app, so every page tab shares it: selecting another page launches that
 * page afresh in the same view, and the root tab only takes the view off screen.
 */
export function AppBotPanel({
  app,
  botApiRoom,
  conversation,
  hidden,
  obstructed = false,
  onBackToChat,
  onPanelContext,
  onRequestConsumed,
  pages,
  request,
  snapshot
}: {
  app: AppDescriptor
  /** Bot API apps own their web login, so their room never needs an Atum account link. */
  botApiRoom: boolean
  /** The app chat's room and its existing handlers: the Conversation section (slice 4). */
  conversation?: AppPanelConversation
  hidden: boolean
  /** Temporary occlusion (modal/drawer scrim/compact entrance): detaches native view without destroying it. */
  obstructed?: boolean
  onBackToChat(): void
  /** The page the chat may name, in the person's language, and null as soon as there is none. */
  onPanelContext?(context: (AppPanelContextIntent & { label: string }) | null): void
  onRequestConsumed?(serial: number): void
  /** The app's page tabs, held by the workbench beside its other tabs. */
  pages: AppPanelPages
  request?: AppBotRouteRequest
  snapshot: MatrixSnapshot
}) {
  const { locale } = useI18n()
  const copy = useAppCopy()
  const words = panelCopy[locale] ?? panelCopy.en
  const manageWords = manageCopy[locale] ?? manageCopy.en
  const bridge = window.atumMatrix.apps
  const systemDark = useMediaQuery('(prefers-color-scheme: dark)')
  const outerAppearance = matrixDisplayMode(snapshot.displayPreferences?.appearance.value, systemDark)
  const scope = JSON.stringify([
    snapshot.identity?.userId, snapshot.identity?.deviceId, snapshot.petScope,
    app.app_id, app.app_version_id, app.bot?.device_generation, botApiRoom
  ])
  const [menuState, setMenuState] = useState<{ scope: string; value: MatrixAppMenu } | null>(null)
  const menu = menuState?.scope === scope ? menuState.value : null
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  // `purpose` belongs to the page's tab, not to the latest menu: an Account or Settings row opens
  // `manage` and keeps it through menu refreshes (the frozen contract may omit a role while its route
  // stays), retries and visibility changes until the tab closes.
  const [held, setHeld] = useState<HeldPage>({ routeId: null, revision: 0, fresh: false })
  const selected = pages.active
  const pagesRef = useRef(pages)
  pagesRef.current = pages
  const [navigation, setNavigation] = useState<AppViewState | null>(null)
  const [pageContext, setPageContext] = useState<(AppViewPanelContext & { viewId: string }) | null>(null)
  const [loading, setLoading] = useState(false)
  const [openedInBrowser, setOpenedInBrowser] = useState(false)
  // The Atum-owned Account or Permissions screen open over the home, if any (plan §6).
  const [manageScreen, setManageScreen] = useState<ManageScreen | null>(null)
  const [homeSerial, setHomeSerial] = useState(pages.homeSerial)
  const manageTitle = useRef<HTMLHeadingElement>(null)
  const panelCard = useRef<HTMLElement>(null)
  const panelRoot = useRef<HTMLDivElement>(null)
  // `default_page` opens once per panel, on the first menu; Back to the pages never re-triggers it.
  const defaultConsidered = useRef(false)
  // Read inside the effect without making the menu itself a dependency (that would re-read).
  const holdsMenu = useRef(false)
  holdsMenu.current = menu !== null
  const previousScope = useRef(scope)

  // Both follow the workbench's selection in the same render, before anything of it is committed: the
  // native view never comes back on screen with the page of the tab just left.
  const heldStays = !hidden && pages.tabs.some(tab => tab.route.id === held.routeId)

  // A late notification while detached is from the previous visit. Reattaching publishes a new revision.
  if (pageContext && (hidden || selected === null)) {
    setPageContext(null)
  }

  if (selected !== null ? held.routeId !== selected : held.routeId !== null && !heldStays) {
    // Another page was selected (launch it in the same view), or the held page's tab closed (drop it).
    // Hiding the panel closes the view, so a page not on screen then is not launched again behind the
    // root tab: only its own tab opens it.
    setHeld(prev => ({ routeId: selected, revision: prev.revision + 1, fresh: false }))
    setNavigation(null)
    setPageContext(null)
  }

  if (homeSerial !== pages.homeSerial) {
    setHomeSerial(pages.homeSerial)
    setManageScreen(null)
  }

  useEffect(() => {
    if (previousScope.current === scope) {
      return
    }

    previousScope.current = scope
    defaultConsidered.current = false
    setFailed(false)
    pagesRef.current.reconcile(null)
    setNavigation(null)
  }, [scope])

  const botUnavailable =
    app.availability !== 'available' ||
    app.bot?.state !== 'active' ||
    !app.bot.device

  const ready =
    snapshot.state === 'ready' &&
    snapshot.apps?.state === 'ready' &&
    !botUnavailable

  // A transient sync reconnect or background catalog reload while a menu is already held
  // must never wipe the rendered menu or flash an unavailable notice mid-chat.
  const transientRefresh =
    !botUnavailable &&
    (snapshot.state === 'connecting' || snapshot.state === 'offline' ||
      (snapshot.state === 'ready' && snapshot.apps?.state === 'loading'))

  const menuHeldDuringRefresh = holdsMenu.current && transientRefresh
  const effectiveReady = ready || menuHeldDuringRefresh

  // Retry on an app that is not ready asks main for the app catalog again (the existing catalog
  // read, under main's own rate limits): one deliberate read per click, never a timer. A paused bot
  // is a decision, not a fault, so it offers none. Nothing launches or is sent from here.
  const [recovering, setRecovering] = useState(false)
  const recoveringNow = useRef(false)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false
    }
  }, [])

  const recoverable = snapshot.state === 'ready' && app.bot?.state !== 'paused' && Boolean(bridge?.refresh)

  const recover = () => {
    if (recoveringNow.current || !bridge?.refresh) {
      return
    }

    recoveringNow.current = true
    setRecovering(true)
    void bridge
      .refresh()
      .catch(() => undefined)
      .finally(() => {
        recoveringNow.current = false

        if (mounted.current) {
          setRecovering(false)
        }
      })
  }

  const linked = !requiresPlatformConnection(app.link)
  const menuAllowed = linked || botApiRoom
  const name = app.bot?.display_name ?? appLocalizedCopy(app.name, locale, app.app)
  const subtitle = appLocalizedCopy(app.subtitle, locale)

  // The chat's setup card runs Connect and agreement (§4.4); the panel only hands off to it, and
  // only where the chat mounts it (the same predicate as `app.tsx`). The panel's app is the bot of
  // this exact direct room, so an app declaring an intake is the chat's direct-intake app.
  const setupMounted = appBotSetupMounted({
    hasBot: Boolean(app.bot),
    botApiRoom,
    directIntake: app.intake_profile !== undefined
  })

  const manage = useAppManage({ app, bridge, hidden, locale, screen: manageScreen, setupMounted, snapshot })

  // Connect, Reconnect, Agree again: the panel's existing hand-off to the chat (its Connect button's).
  const handOffToChat = () => {
    manage.handOff()
    onBackToChat()
  }
  useManageFocus(manageScreen, manageTitle, panelRoot)

  useEffect(() => {
    let live = true

    if (botUnavailable || !menuAllowed) {
      // Drop revoked routes without resetting the once-per-panel default-page decision.
      if (!transientRefresh) {
        setMenuState(null)
        pagesRef.current.reconcile(null)
      }

      return
    }

    if (hidden || !ready || !bridge) {
      return
    }

    // A failed refresh never drops a menu already on screen (a rate-limited read must not turn
    // the panel back into a loading state); only a panel with no menu asks again from the start.
    if (!holdsMenu.current) {
      setFailed(false)
    }

    // A menu that never answers becomes the same recoverable notice as one that fails.
    const timeout = window.setTimeout(() => {
      if (live && !holdsMenu.current) {
        live = false
        setFailed(true)
      }
    }, 15_000)

    void bridge.menu(app.app_id).then(
      value => {
        if (!live) {
          return
        }

        window.clearTimeout(timeout)

        if (value.app.app_id !== app.app_id || value.app.app_version_id !== app.app_version_id) {
          setFailed(true)

          return
        }

        setFailed(false)
        setMenuState({ scope, value })
        // A page this menu names as a role becomes signed-only (stricter, never looser), and one it
        // no longer offers closes with its tab.
        pagesRef.current.reconcile({ routes: launchableRoutes(value), manageIds: appManageRouteIds(value.manage) })
      },
      () => {
        if (live) {
          setFailed(true)
        }
      }
    )

    return () => {
      live = false
      window.clearTimeout(timeout)
    }
  }, [app.app_id, app.app_version_id, attempt, botUnavailable, bridge, hidden, menuAllowed, ready, scope, transientRefresh])

  useEffect(() => {
    if (hidden || !effectiveReady) {
      setNavigation(null)
    }
  }, [effectiveReady, hidden])

  useEffect(
    () =>
      bridge?.onReturn(() => {
        if (!hidden) {
          onBackToChat()
        }
      }),
    [bridge, hidden, onBackToChat]
  )

  // The roster click already opened the app's canonical chat. Keep that route available to
  // main for an explicit request, but do not offer a second "Chat" destination beside the chat
  // the person is already using. The id comes from the catalog; the renderer never infers a URL.
  // Declared `atum.app-panel/1` pages give the order and glyphs; without them, the menu's routes.
  // The app's own account and settings pages (`atum.app-manage/1` roles) live under Account and
  // Settings instead, so they are never Pages, never duplicated and never take a ⌘1–9 shortcut.
  const manageIds = useMemo(() => appManageRouteIds(menu?.manage), [menu?.manage])

  const routes = useMemo(() => {
    const declared: AppPageRoute[] = menu?.pages
      ? menu.pages.flatMap(page => {
          const route = menu.routes.find(route => route.id === page.routeId)

          return route ? [{ ...route, icon: page.glyph }] : []
        })
      : (menu?.routes ?? [])

    return declared.filter(route => route.id !== app.bot?.open_route_id && !manageIds.has(route.id))
  }, [app.bot?.open_route_id, manageIds, menu])

  const launchable = useMemo(() => (menu ? launchableRoutes(menu) : []), [menu])

  // The page the native view holds, and whether its own tab is the one on screen. On the root tab the
  // page stays loaded, off screen, so its tab returns to it as it was left.
  const heldRoute = launchable.find(route => route.id === held.routeId)
  const currentRoute = selected !== null ? heldRoute : undefined
  const heldPurpose = pages.tabs.find(tab => tab.route.id === held.routeId)?.purpose
  // A role's page opens signed only (R3-A2): main never takes the plain-page fallback for it.
  const managePurpose = heldRoute && heldPurpose === 'manage' ? ('manage' as const) : undefined

  // The launched page's declared appearance (look-pack v1.3), else the app's, else the legacy look.
  // Synchronous from the cached look: a page switch or Back home restyles on the same frame, and the
  // page's first paint already carries it. Never a URL match: the route Atum launched.
  const look = resolveAppPanelLook(app, outerAppearance, {
    routeId: currentRoute?.id ?? null,
    workspaceLook: menu?.app.look
  })

  const choose = useCallback(
    (id: string, purpose: AppPagePurpose = 'page') => {
      const route = launchable.find(candidate => candidate.id === id)

      if (route) {
        setManageScreen(null)
        pagesRef.current.open(route, purpose)
      }
    },
    [launchable]
  )

  const closeManageScreen = () => setManageScreen(null)

  // Back walks the page's own history and stops at its root: the app's home is its own tab.
  const canGoBack = Boolean(navigation?.canGoBack && !navigation.atRouteRoot)

  const goBack = () => {
    if (navigation && canGoBack) {
      void bridge?.view.back?.(navigation.viewId)
    }
  }

  const goForward = () => {
    if (navigation?.canGoForward) {
      void bridge?.view.forward?.(navigation.viewId)
    }
  }

  // A loaded page reloads (main never reloads a one-time launch URL: it launches afresh);
  // a page that failed or never opened is reopened as a fresh launch so main supersedes
  // any in-flight opening instead of returning the same view ID to both mounts.
  const reload = () => {
    if (navigation && navigation.status === 'ready') {
      void bridge?.view.reload(navigation.viewId)
    } else {
      setNavigation(null)
      setHeld(prev => ({ ...prev, revision: prev.revision + 1, fresh: true }))
    }
  }

  const matched = navigation?.matchedRouteId
  const externalBlocked = Boolean(managePurpose) || (typeof matched === 'string' && manageIds.has(matched))

  const openInBrowser = () => {
    // R3-A2: an Account or Settings page is the app's own, opened signed in the panel only.
    if (!navigation || !bridge?.view.external || externalBlocked) {
      return
    }

    void bridge.view.external(navigation.viewId).then(result => {
      if (!('error' in result)) {
        setOpenedInBrowser(true)
      }
    }, () => undefined)
  }

  useEffect(() => {
    if (!openedInBrowser) {
      return
    }

    const timer = window.setTimeout(() => setOpenedInBrowser(false), OPENED_NOTICE_MS)

    return () => window.clearTimeout(timer)
  }, [openedInBrowser])

  // A URL match retitles the bar only onto a page this panel shows (or the open one): an app
  // whose chat route sits at "/" must not retitle every undeclared sub-page with the chat's name.
  const activeId = matched && (matched === selected || routes.some(route => route.id === matched)) ? matched : selected
  const shownRoute = launchable.find(route => route.id === activeId) ?? currentRoute

  // The guest owns its own keys (T7): ⌘/Ctrl+1–9 switch pages only while the host has focus.
  const onNavigation = (state: AppViewState) => {
    setNavigation(previous => (previous?.viewId === state.viewId ? { ...previous, ...state } : state))
  }

  // T11: a valid declared `default_page` opens directly when the app is linked and available;
  // otherwise (absent, unlinked, unavailable, or an explicit request) the page list stays home.
  // A Bot API room may browse its pages, but it is never proof of a link: an app that declares an
  // external account opens its default page only once that account is linked.
  useEffect(() => {
    // Restoring the list after an outage, automatically or by hand, is not a new panel open.
    if (app.bot?.state === 'unavailable') {
      defaultConsidered.current = true
    }

    if (!menu || defaultConsidered.current) {
      return
    }

    defaultConsidered.current = true
    const target = menu.defaultPage

    if (
      !target ||
      selected !== null ||
      pagesRef.current.tabs.length > 0 ||
      // An explicit management screen opened before the menu arrived wins over the default page.
      manageScreen !== null ||
      request?.appId === app.app_id ||
      !ready ||
      !linked ||
      !routes.some(route => route.id === target)
    ) {
      return
    }

    choose(target)
  }, [app.app_id, app.bot?.state, choose, linked, manageScreen, menu, ready, request?.appId, routes, selected])

  useEffect(() => {
    const requested = request && launchable.find(route => route.id === request.routeId)

    if (
      !menu ||
      !request ||
      request.appId !== app.app_id ||
      !ready ||
      !menuAllowed ||
      !requested
    ) {
      return
    }

    setNavigation(null)
    setPageContext(null)
    setManageScreen(null)
    pagesRef.current.open(requested, appManageRouteIds(menu.manage).has(requested.id) ? 'manage' : 'page')
    // Keep `<AtumAppView>` mounted so main reuses the 1 visible container for `{account, generation, app}`
    // while still executing a fresh signed launch for the requested route/start_param, whether or not
    // the page already had a tab.
    setHeld(prev => ({
      routeId: requested.id,
      revision: prev.revision + 1,
      fresh: false,
      ...(request.startParam ? { startParam: request.startParam } : {})
    }))
    onRequestConsumed?.(request.serial)
  }, [app.app_id, launchable, menu, menuAllowed, onRequestConsumed, ready, request])

  const routeLabel = (route: AppPageRoute) => appLocalizedCopy(route.label, locale, route.id)

  // Only a page this panel lists has a name to show; the app's chat, account and settings never do.
  // Only while its own tab is on screen, too: the root tab, or any other tab, names no page.
  const contextRoute =
    pageContext && !hidden && ready && currentRoute && !managePurpose
      ? routes.find(route => route.id === pageContext.routeId)
      : undefined

  const contextLabel = contextRoute && [routeLabel(contextRoute), pageContext?.label].filter(Boolean).join(' · ')
  const contextCallback = useRef(onPanelContext)
  contextCallback.current = onPanelContext

  useLayoutEffect(() => {
    contextCallback.current?.(
      pageContext && contextLabel
        ? { appId: app.app_id, viewId: pageContext.viewId, revision: pageContext.revision, label: contextLabel }
        : null
    )
  }, [app.app_id, contextLabel, pageContext])

  useLayoutEffect(() => () => contextCallback.current?.(null), [])

  // Escape is never taken here (T7): a menu or a page closes on its own, and the way back to the chat is Close or
  // the host chord.
  const onPanelKeyDown = (event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      !(event.metaKey || event.ctrlKey) ||
      event.altKey ||
      event.shiftKey ||
      isEditableTarget(event.target)
    ) {
      return
    }

    if (/^[1-9]$/.test(event.key)) {
      const route = routes[Number(event.key) - 1]

      if (route && !(event.target instanceof Element && event.target.closest('[role="dialog"],[role="alertdialog"],[role="menu"]'))) {
        event.preventDefault()
        choose(route.id)
      }
    } else if (event.key.toLowerCase() === 'r' && currentRoute) {
      event.preventDefault()
      reload()
    }
  }

  // The chords answer from the panel and from the workbench's own strip above it, where focus stays
  // after a tab is picked; while another tab is selected the panel is hidden and takes none.
  const keyHandler = useRef(onPanelKeyDown)
  keyHandler.current = onPanelKeyDown

  useEffect(() => {
    const node = panelCard.current?.closest<HTMLElement>('[data-atum-workspace]') ?? panelCard.current

    if (hidden || !node) {
      return
    }

    const listen = (event: KeyboardEvent) => keyHandler.current(event)
    node.addEventListener('keydown', listen)

    return () => node.removeEventListener('keydown', listen)
  }, [hidden])

  // An Atum-owned screen sits under the same bar, with the same Back to the app's home.
  const showsPage = Boolean(bridge && currentRoute)
  const onManageScreen = Boolean(manageScreen && !showsPage)

  const manageScreenTitle =
    manageScreen === 'account'
      ? manageWords.account.title
      : manageScreen === 'about'
        ? manageWords.about.title
        : manageWords.settings.permissionsTitle

  // A role row follows the page rule (no new authority): closed while the app needs the Atum
  // connection and this is not a Bot API room, with the reason drawn under it.
  const roleRow = (id: string | undefined): ManageRouteRow | undefined => {
    const route = id ? menu?.routes.find(candidate => candidate.id === id) : undefined

    return route
      ? { route, gated: route.session === 'required' && !linked && !botApiRoom, onOpen: () => choose(route.id, 'manage') }
      : undefined
  }

  const roles = menu?.manage
    ? { account: roleRow(menu.manage.accountRouteId), settings: roleRow(menu.manage.settingsRouteId) }
    : undefined

  const openLink = window.atumMatrix?.openLink ? (url: string) => window.atumMatrix.openLink(url) : undefined

  // One slim row above the page: its own Back and Forward, Reload and Open in browser. The tab above
  // already names the page, so the row names it only once the app has moved on to another of its pages.
  const bar = showsPage ? (
    <header className="app-panel-bar" data-app-panel-bar>
      <Tip label={words.back}>
        <button aria-label={words.back} className="ak-iconbtn ak-iconbtn--sm" data-app-panel-back disabled={!canGoBack} onClick={goBack} type="button">
          <ChevronLeft aria-hidden className="ak-icon" />
        </button>
      </Tip>
      <Tip label={words.forward}>
        <button
          aria-label={words.forward}
          className="ak-iconbtn ak-iconbtn--sm"
          data-app-panel-forward
          disabled={!navigation?.canGoForward || !bridge?.view.forward}
          onClick={goForward}
          type="button"
        >
          <ChevronRight aria-hidden className="ak-icon" />
        </button>
      </Tip>
      <Tip label={words.reload}>
        <button aria-label={words.reload} className="ak-iconbtn ak-iconbtn--sm" data-app-panel-reload onClick={reload} type="button">
          <RefreshCw aria-hidden className="ak-icon" />
        </button>
      </Tip>
      <h2 className={cn('app-panel-title', shownRoute?.id === selected && 'sr-only')} data-app-panel-page>
        <span className="app-panel-heading">{shownRoute ? routeLabel(shownRoute) : name}</span>
      </h2>
      <span aria-hidden className="app-panel-bar-spacer" />
      {openedInBrowser && (
        <span className="app-panel-bar-note" data-app-panel-opened role="status">
          <Check aria-hidden className="ak-icon" />
          {words.openedInBrowser}
        </span>
      )}
      {/* An Account or Settings page never leaves the panel (R3-A2); main refuses it too. */}
      {!externalBlocked && (
        <Tip label={words.openInBrowser}>
          <button
            aria-label={words.openInBrowser}
            className="ak-iconbtn ak-iconbtn--sm"
            data-app-panel-external
            disabled={!navigation || !bridge?.view.external}
            onClick={openInBrowser}
            type="button"
          >
            <ExternalLink aria-hidden className="ak-icon" />
          </button>
        </Tip>
      )}
      {loading && <span aria-hidden className="app-panel-progress app-panel-hairline" />}
    </header>
  ) : onManageScreen ? (
    <header className="app-panel-bar" data-app-panel-bar>
      <Tip label={words.back}>
        <button
          aria-label={words.back}
          className="ak-iconbtn ak-iconbtn--sm"
          data-app-panel-manage-back
          onClick={closeManageScreen}
          type="button"
        >
          <ChevronLeft aria-hidden className="ak-icon" />
        </button>
      </Tip>
      <h2 className="app-panel-title" data-app-panel-manage-title ref={manageTitle} tabIndex={-1}>
        <span className="app-panel-heading">{manageScreenTitle}</span>
      </h2>
    </header>
  ) : null

  // Always the first thing in the card, on every tab: it is the one live view, and moving it in the
  // tree would close and relaunch it.
  const view = bridge && heldRoute && !hidden && effectiveReady && (
    <div
      className={cn('app-panel-view', look.pageTone && `ak-${look.pageTone}`)}
      data-app-panel-host-ground={look.hostGround ? '' : undefined}
      data-app-panel-view
      hidden={!showsPage}
    >
      <AtumAppView
        app={app.app}
        background={look.pageBase}
        bridge={bridge.view}
        fresh={held.fresh}
        hidden={false}
        key={`${app.app}:${app.app_version_id}`}
        linkRecovery={
          managePurpose
            ? { label: words.linkLabel, message: manageWords.routeNeedsConnection(name) }
            : app.link.mode === 'none'
              ? { label: words.linkLabel, message: words.linkMessage(name) }
              : undefined
        }
        navigationRevision={held.revision}
        obstructed={obstructed || !showsPage}
        onConnect={onBackToChat}
        onLoadingChange={setLoading}
        onNavigation={onNavigation}
        onPanelContext={setPageContext}
        panelPresentation={
          managePurpose
            ? {
                failed: manageWords.rowUnavailable,
                failedRetry: manageWords.account.retry,
                offline: words.offline,
                slow: words.slow,
                retry: words.retry
              }
            : { failed: words.failed, offline: words.offline, slow: words.slow, retry: words.retry }
        }
        purpose={managePurpose}
        routeId={heldRoute.id}
        startParam={held.startParam}
      />
    </div>
  )

  const home = manageScreen === 'account' ? (
    <AppAccountScreen app={app} appName={name} manage={manage} onHandOff={handOffToChat} words={manageWords} />
  ) : manageScreen === 'permissions' ? (
    <AppPermissionsScreen
      appName={name}
      launchV2={menu?.launchV2}
      manage={manage}
      onHandOff={handOffToChat}
      words={manageWords}
    />
  ) : manageScreen === 'about' ? (
    <AppAboutScreen app={app} locale={locale} openLink={openLink} words={manageWords} />
  ) : (
    <div className="app-panel-home" ref={panelRoot}>
      {/* The app's identity, centred on the panel's ground: its icon, its name and seal, its subtitle. */}
      <header className="app-panel-identity" data-app-panel-identity>
        <span className="ak-appicon-frame app-panel-avatar">
          <AppCatalogAvatar app={app} className="size-18 text-[1.75rem]" locale={locale} tile />
        </span>
        <div className="app-panel-name">
          <h2 className="app-panel-name-text" data-app-catalog-name>
            {name}
          </h2>
          <VerifiedMark size="md" subject="app" tier={appVerificationTier(app)} />
        </div>
        {subtitle && <p className="app-panel-subtitle">{subtitle}</p>}
      </header>

      {/* The pages: one grouped, raised list under the identity, each row its glyph, its name and its shortcut. */}
      <section aria-label={words.openIn(name)} className="app-panel-pages" data-app-panel-pages>
        {!menuAllowed && !menuHeldDuringRefresh ? (
          // One action, nothing else: the connect card itself lives in the chat.
          <button
            className="ak-btn ak-btn--lg ak-btn--primary app-panel-primary"
            data-app-panel-connect
            onClick={onBackToChat}
            type="button"
          >
            {copy.connect}
          </button>
        ) : !effectiveReady || (!menu && failed) ? (
          <NoticeBand role="status" tone="notice">
            {copy.unavailable}
            {ready ? (
              <Button onClick={() => setAttempt(value => value + 1)} size="sm" variant="text">
                {copy.retry}
              </Button>
            ) : (
              recoverable && (
                <Button
                  data-app-panel-recover
                  disabled={recovering || snapshot.apps?.state === 'loading'}
                  onClick={recover}
                  size="sm"
                  variant="text"
                >
                  {copy.retry}
                </Button>
              )
            )}
          </NoticeBand>
        ) : !menu ? (
          <div aria-busy className="app-panel-list" data-app-panel-loading>
            <span className="sr-only" role="status">
              {copy.loading}
            </span>
            {[0, 1, 2, 3].map(index => (
              <span aria-hidden className="app-panel-page app-panel-page--placeholder" key={index}>
                <span className="ak-skeleton app-panel-page-skeleton" />
              </span>
            ))}
          </div>
        ) : routes.length === 0 ? (
          <p className="app-panel-empty">{words.noScreens}</p>
        ) : (
          <ul className="app-panel-list" data-app-bot-functions data-app-panel-list role="list">
            {routes.map((route, index) => {
              const Icon = appSurfaceIcon(route.icon)
              // The hint is the shortcut onPanelKeyDown takes: ⌘/Ctrl with the page's place, for the first nine.
              const shortcut = index < 9 ? index + 1 : null

              return (
                <li key={route.id}>
                  <button
                    aria-keyshortcuts={shortcut ? `${IS_MAC ? 'Meta' : 'Control'}+${shortcut}` : undefined}
                    className="app-panel-page"
                    data-app-panel-page-route={route.id}
                    disabled={route.session === 'required' && !linked && !botApiRoom}
                    onClick={() => choose(route.id)}
                    type="button"
                  >
                    <Icon aria-hidden className="ak-icon app-panel-page-glyph" />
                    <span className="app-panel-page-label">{routeLabel(route)}</span>
                    {shortcut && (
                      <kbd aria-hidden className="app-panel-page-shortcut" data-app-panel-shortcut>
                        {formatCombo(`mod+${shortcut}`)}
                      </kbd>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {/* Atum's own sections, the same for every app: what it declares and what the live reads say. */}
      <AppManageHome
        about={appAboutShown(app, locale)}
        appName={name}
        conversation={
          conversation ? (
            <AppConversationSection conversation={conversation} snapshot={snapshot} words={manageWords} />
          ) : undefined
        }
        manage={manage}
        onOpen={setManageScreen}
        roles={roles}
        words={manageWords}
      />
    </div>
  )

  // The workbench's tab strip stands in the window's title band, in Atum's own theme; the app's declared look is
  // this rounded card below it (REQ-DESKTOP-SHELL-POLISH-ISOLATION-01), as every side panel's card stands.
  return (
    <section
      aria-label={name}
      className={cn(
        'app-panel',
        look.appearance ? `ak-${look.appearance}` : look.ground && (look.tone === 'dark' ? 'ak-dark' : 'ak-light')
      )}
      data-app-bot-panel={app.app}
      data-app-panel-accent={look.accent ? true : undefined}
      data-app-panel-appearance={look.appearance}
      data-app-panel-appearance-source={look.appearanceSource}
      data-app-panel-backing={look.backing ? '' : undefined}
      data-atum-look={look.ground ? 'pack' : undefined}
      data-atum-look-tone={look.tone}
      ref={panelCard}
      style={look.style}
    >
      {bar}
      {view || null}
      {!showsPage ? (
        home
      ) : (
        !effectiveReady && (
          <NoticeBand className="m-(--ak-s3)" role="status" tone="notice">
            {copy.unavailable}
          </NoticeBand>
        )
      )}
    </section>
  )
}

/** Every route a launch may name: the menu's pages and its composer actions, each once. */
function launchableRoutes(menu: MatrixAppMenu): AppPageRoute[] {
  return [...new Map([...menu.routes, ...(menu.actions ?? [])].map(route => [route.id, route])).values()]
}
