import './panel.css'

import { type KeyboardEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { AppCatalogAvatar } from '@/app/atum/app-catalog-presentation'
import { AtumAppView } from '@/app/atum/app-view'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { NoticeBand } from '@/components/ui/error-state'
import { Tip } from '@/components/ui/tooltip'
import { VerifiedMark } from '@/components/verified-mark'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useI18n } from '@/i18n'
import { appSurfaceIcon } from '@/lib/atum-app-surface-icons'
import {
  ArrowsDiagonal,
  ArrowsDiagonalMinimize,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  MoreHorizontal,
  RefreshCw,
  X
} from '@/lib/icons'
import { formatCombo, IS_MAC, isEditableTarget } from '@/lib/keybinds/combo'
import { cn } from '@/lib/utils'

import { appAboutShown, type AppDescriptor, appLocalizedCopy } from '../../../shared/app-catalog'
import { appManageRouteIds } from '../../../shared/app-manage'
import type { AppViewState } from '../../../shared/app-view/ipc'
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
import { manageCopy, panelCopy } from './panel-copy'
import { resolveAppPanelLook } from './panel-look'
import type { AppBotRouteRequest } from './route-request'
import { appBotSetupMounted } from './setup-reach'

type Route = MatrixAppMenu['routes'][number]

/** How long "Opened in browser" stays beside the menu that did it. */
const OPENED_NOTICE_MS = 2_400

/**
 * The workbench's own controls, handed to the panel while it is the workbench's only tab: the
 * panel's bar then *is* the column's single host row (no tab strip above it).
 */
export interface AppPanelHostChrome {
  /** Leads the row when the panel owns the frame (drawer or focus). */
  windowControls?: ReactNode
  /** Focus mode: the panel over the chat column. Absent where there is no split to return to. */
  focus?: { active: boolean; onChange(value: boolean): void }
  onClose(): void
}

/** Preserve user-visible identity, state and recovery behavior across connection changes. */
/** What the person selected: an ordinary page, or an Account or Settings role page (signed only). */
type PagePurpose = 'page' | 'manage'

export function AppBotPanel({
  app,
  botApiRoom,
  chrome,
  conversation,
  hidden,
  obstructed = false,
  onBackToChat,
  onRequestConsumed,
  request,
  snapshot
}: {
  app: AppDescriptor
  /** Bot API apps own their web login, so their room never needs an Atum account link. */
  botApiRoom: boolean
  /** Present while the panel is the workbench's sole tab: one merged host row. */
  chrome?: AppPanelHostChrome
  /** The app chat's room and its existing handlers: the Conversation section (slice 4). */
  conversation?: AppPanelConversation
  hidden: boolean
  /** Temporary occlusion (modal/drawer scrim/compact entrance): detaches native view without destroying it. */
  obstructed?: boolean
  onBackToChat(): void
  onRequestConsumed?(serial: number): void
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
  // `purpose` belongs to the person's selection, not to the latest menu: an Account or Settings
  // row opens `manage` and keeps it through menu refreshes (the frozen contract may omit a role
  // while its route stays), retries and visibility changes until a new selection replaces it.
  const [page, setPage] = useState<{ routeId: string | null; revision: number; fresh: boolean; purpose: PagePurpose }>({
    routeId: null,
    revision: 0,
    fresh: false,
    purpose: 'page'
  })
  const selected = page.routeId
  // A bot message's route button may carry a start parameter for the page it opens; it belongs to
  // that one opening only, never to a page the person picks afterwards.
  const [startParam, setStartParam] = useState<string>()
  const [navigation, setNavigation] = useState<AppViewState | null>(null)
  const [loading, setLoading] = useState(false)
  const [openedInBrowser, setOpenedInBrowser] = useState(false)
  // The Atum-owned Account or Permissions screen open over the home, if any (plan §6).
  const [manageScreen, setManageScreen] = useState<ManageScreen | null>(null)
  const manageTitle = useRef<HTMLHeadingElement>(null)
  const panelRoot = useRef<HTMLDivElement>(null)
  // `default_page` opens once per panel, on the first menu; Back to the pages never re-triggers it.
  const defaultConsidered = useRef(false)
  // Read inside the effect without making the menu itself a dependency (that would re-read).
  const holdsMenu = useRef(false)
  holdsMenu.current = menu !== null
  const previousScope = useRef(scope)

  useEffect(() => {
    if (previousScope.current === scope) {
      return
    }

    previousScope.current = scope
    defaultConsidered.current = false
    setFailed(false)
    setPage(prev => ({ routeId: null, revision: prev.revision, fresh: false, purpose: 'page' }))
    setStartParam(undefined)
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
        setPage(prev => ({ routeId: null, revision: prev.revision, fresh: false, purpose: 'page' }))
        setStartParam(undefined)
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
        // A page that a fresh menu names as a role becomes signed-only (stricter, never looser);
        // a menu that omits a role never downgrades a management selection.
        const roleIds = appManageRouteIds(value.manage)
        setPage(prev =>
          prev.routeId !== null && prev.purpose !== 'manage' && roleIds.has(prev.routeId) ? { ...prev, purpose: 'manage' } : prev
        )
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
    const declared: Route[] = menu?.pages
      ? menu.pages.flatMap(page => {
          const route = menu.routes.find(route => route.id === page.routeId)

          return route ? [{ ...route, icon: page.glyph }] : []
        })
      : (menu?.routes ?? [])

    return declared.filter(route => route.id !== app.bot?.open_route_id && !manageIds.has(route.id))
  }, [app.bot?.open_route_id, manageIds, menu])

  const launchable = useMemo(
    () =>
      menu ? [...new Map([...menu.routes, ...(menu.actions ?? [])].map(route => [route.id, route])).values()] : [],
    [menu]
  )

  const currentRoute = launchable.find(route => route.id === selected)
  // A role's page opens signed only (R3-A2): main never takes the plain-page fallback for it.
  const managePurpose = currentRoute && page.purpose === 'manage' ? ('manage' as const) : undefined

  // The launched page's declared appearance (look-pack v1.3), else the app's, else the legacy look.
  // Synchronous from the cached look: a page switch or Back home restyles on the same frame, and the
  // page's first paint already carries it. Never a URL match: the route Atum launched.
  const look = resolveAppPanelLook(app, outerAppearance, {
    routeId: currentRoute?.id ?? null,
    workspaceLook: menu?.app.look
  })

  // In the card, Atum's bar follows the declared appearance, so its menus (portalled to the body,
  // outside the card's Kit theme) carry the same theme. The merged host row stays the window's.
  const menuTheme = !chrome && look.appearance ? `ak-${look.appearance} app-panel-menu` : undefined

  const choose = useCallback((id: string, purpose: PagePurpose = 'page') => {
    setManageScreen(null)
    setPage(prev => ({ routeId: id, revision: prev.revision + 1, fresh: false, purpose }))
    setNavigation(null)
    setStartParam(undefined)
  }, [])

  const goHome = () => {
    setManageScreen(null)
    setNavigation(null)
    setStartParam(undefined)
    setPage(prev => ({ routeId: null, revision: prev.revision, fresh: false, purpose: 'page' }))
  }

  // Back walks the page's own history first; at a page's root it returns to the app's pages.
  const goBack = () => {
    if (navigation?.canGoBack && !navigation.atRouteRoot) {
      void bridge?.view.back?.(navigation.viewId)
    } else {
      goHome()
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
      setPage(prev => ({ ...prev, revision: prev.revision + 1, fresh: true }))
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
    if (
      !menu ||
      !request ||
      request.appId !== app.app_id ||
      !ready ||
      !menuAllowed ||
      !launchable.some(route => route.id === request.routeId)
    ) {
      return
    }

    setNavigation(null)
    setManageScreen(null)
    setStartParam(request.startParam)
    // Keep `<AtumAppView>` mounted so main reuses the 1 visible container for `{account, generation, app}`
    // while still executing a fresh signed launch for the requested route/start_param.
    setPage(prev => ({
      routeId: request.routeId,
      revision: prev.revision + 1,
      fresh: false,
      purpose: appManageRouteIds(menu.manage).has(request.routeId) ? 'manage' : 'page'
    }))
    onRequestConsumed?.(request.serial)
  }, [app.app_id, launchable, menu, menuAllowed, onRequestConsumed, ready, request])

  const routeLabel = (route: Route) => appLocalizedCopy(route.label, locale, route.id)

  // Escape is never taken here (T7): a menu or a page closes on its own, and the way back to the chat is Close or
  // the host chord.
  const onPanelKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || isEditableTarget(event.target)) {
      return
    }

    if (/^[1-9]$/.test(event.key)) {
      const index = Number(event.key)
      const route = index >= 1 && index <= routes.length ? routes[index - 1] : undefined

      if (route && !(event.target instanceof Element && event.target.closest('[role="dialog"],[role="alertdialog"],[role="menu"]'))) {
        event.preventDefault()
        choose(route.id)
      }
    } else if (event.key.toLowerCase() === 'r' && currentRoute) {
      event.preventDefault()
      reload()
    }
  }

  // Atum's one bar: Back/Forward, the app and its page (a page switcher), Focus, More, Close. Its progress line runs
  // along its bottom edge, above the native view's bounds.
  // An Atum-owned screen sits under the same bar, with the same Back to the app's home.
  const onManageScreen = Boolean(manageScreen && !(bridge && currentRoute))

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

  const bar = (chrome || (bridge && currentRoute) || onManageScreen) ? (
    <header
      className={cn('app-panel-bar', chrome && 'app-panel-bar--host')}
      data-app-panel-bar
      data-app-panel-host-bar={chrome ? '' : undefined}
    >
      {chrome?.windowControls}
      {bridge && currentRoute ? (
        <>
          <Tip label={words.back}>
            <button aria-label={words.back} className="ak-iconbtn ak-iconbtn--sm" onClick={goBack} type="button">
              <ChevronLeft aria-hidden className="ak-icon" />
            </button>
          </Tip>
          {navigation?.canGoForward && bridge.view.forward && (
            <Tip label={words.forward}>
              <button
                aria-label={words.forward}
                className="ak-iconbtn ak-iconbtn--sm"
                data-app-panel-forward
                onClick={goForward}
                type="button"
              >
                <ChevronRight aria-hidden className="ak-icon" />
              </button>
            </Tip>
          )}
          <h2 className="app-panel-title" data-app-panel-page>
            {routes.length > 1 ? (
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <button className="app-panel-switch" data-app-panel-switch type="button">
                    <AppCatalogAvatar app={app} className="size-5 text-[0.5625rem]" locale={locale} tile />
                    <span className="truncate">{shownRoute ? routeLabel(shownRoute) : name}</span>
                    <ChevronDown aria-hidden className="ak-icon app-panel-switch-caret" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className={cn('min-w-48', menuTheme)}>
                  {routes.map((route, index) => {
                    const Icon = appSurfaceIcon(route.icon)

                    return (
                      <DropdownMenuItem
                        data-app-panel-switch-item={route.id}
                        disabled={route.session === 'required' && !linked && !botApiRoom}
                        key={route.id}
                        onSelect={() => choose(route.id)}
                      >
                        <Icon aria-hidden />
                        <span className="min-w-0 flex-1 truncate">{routeLabel(route)}</span>
                        {route.id === activeId && <Check aria-hidden />}
                        {index < 9 && <DropdownMenuShortcut>{formatCombo(`mod+${index + 1}`)}</DropdownMenuShortcut>}
                      </DropdownMenuItem>
                    )
                  })}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <span className="app-panel-switch">
                <AppCatalogAvatar app={app} className="size-5 text-[0.5625rem]" locale={locale} tile />
                <span className="truncate">{shownRoute ? routeLabel(shownRoute) : name}</span>
              </span>
            )}
          </h2>
        </>
      ) : onManageScreen ? (
        <>
          <Tip label={words.back}>
            <button
              aria-label={words.back}
              className="ak-iconbtn ak-iconbtn--sm"
              data-app-panel-manage-back
              onClick={goHome}
              type="button"
            >
              <ChevronLeft aria-hidden className="ak-icon" />
            </button>
          </Tip>
          <h2 className="app-panel-title" data-app-panel-manage-title ref={manageTitle} tabIndex={-1}>
            <span className="app-panel-switch">
              <AppCatalogAvatar app={app} className="size-5 text-[0.5625rem]" locale={locale} tile />
              <span className="truncate">{manageScreenTitle}</span>
            </span>
          </h2>
        </>
      ) : null}
      <span aria-hidden className="app-panel-bar-spacer" />
      {openedInBrowser && (
        <span className="app-panel-bar-note" data-app-panel-opened role="status">
          <Check aria-hidden className="ak-icon" />
          {words.openedInBrowser}
        </span>
      )}
      {chrome?.focus && (
        <Tip label={chrome.focus.active ? words.unfocus : words.focus}>
          <button
            aria-label={chrome.focus.active ? words.unfocus : words.focus}
            aria-pressed={chrome.focus.active}
            className="ak-iconbtn ak-iconbtn--sm"
            data-app-panel-focus
            onClick={() => chrome.focus?.onChange(!chrome.focus.active)}
            type="button"
          >
            {chrome.focus.active ? (
              <ArrowsDiagonalMinimize aria-hidden className="ak-icon" />
            ) : (
              <ArrowsDiagonal aria-hidden className="ak-icon" />
            )}
          </button>
        </Tip>
      )}
      {bridge && currentRoute && (
        <DropdownMenu modal={false}>
          <Tip label={words.more}>
            <DropdownMenuTrigger asChild>
              <button aria-label={words.more} className="ak-iconbtn ak-iconbtn--sm" data-app-panel-more type="button">
                <MoreHorizontal aria-hidden className="ak-icon" />
              </button>
            </DropdownMenuTrigger>
          </Tip>
          <DropdownMenuContent align="end" className={cn('min-w-44', menuTheme)}>
            <DropdownMenuItem data-app-panel-reload onSelect={reload}>
              <RefreshCw aria-hidden />
              <span className="flex-1">{words.reload}</span>
              <DropdownMenuShortcut>{formatCombo('mod+r')}</DropdownMenuShortcut>
            </DropdownMenuItem>
            {/* An Account or Settings page never leaves the panel (R3-A2); main refuses it too. */}
            {!externalBlocked && (
              <DropdownMenuItem
                data-app-panel-external
                disabled={!navigation || !bridge.view.external}
                onSelect={openInBrowser}
              >
                <ExternalLink aria-hidden />
                <span className="flex-1">{words.openInBrowser}</span>
              </DropdownMenuItem>
            )}
            {routes.length > 1 && (
              <DropdownMenuItem data-app-panel-pages onSelect={goHome}>
                <ChevronLeft aria-hidden />
                <span className="flex-1">{words.pages}</span>
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {chrome && (
        <Tip label={words.close}>
          <button
            aria-label={words.close}
            className="ak-iconbtn ak-iconbtn--sm"
            data-app-panel-close
            onClick={chrome.onClose}
            type="button"
          >
            <X aria-hidden className="ak-icon" />
          </button>
        </Tip>
      )}
      {loading && bridge && currentRoute && <span aria-hidden className="app-panel-progress app-panel-hairline" />}
    </header>
  ) : null

  const card = (content: ReactNode) => (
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
      onKeyDown={chrome ? undefined : onPanelKeyDown}
      style={look.style}
    >
      {content}
    </section>
  )

  const body = (
    <>
      {bridge && currentRoute ? (
        <>
          {!effectiveReady && (
            <NoticeBand className="m-(--ak-s3)" role="status" tone="notice">
              {copy.unavailable}
            </NoticeBand>
          )}
          {!hidden && effectiveReady && (
            <div
              className={cn('app-panel-view', look.pageTone && `ak-${look.pageTone}`)}
              data-app-panel-host-ground={look.hostGround ? '' : undefined}
              data-app-panel-view
            >
              <AtumAppView
                app={app.app}
                background={look.pageBase}
                bridge={bridge.view}
                fresh={page.fresh}
                hidden={false}
                key={`${app.app}:${app.app_version_id}`}
                linkRecovery={
                  managePurpose
                    ? { label: words.linkLabel, message: manageWords.routeNeedsConnection(name) }
                    : app.link.mode === 'none'
                      ? { label: words.linkLabel, message: words.linkMessage(name) }
                      : undefined
                }
                navigationRevision={page.revision}
                obstructed={obstructed}
                onConnect={onBackToChat}
                onLoadingChange={setLoading}
                onNavigation={onNavigation}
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
                routeId={currentRoute.id}
                startParam={startParam}
              />
            </div>
          )}
        </>
      ) : manageScreen === 'account' ? (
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
      )}
    </>
  )

  // The workbench's only tab (REQ-DESKTOP-SHELL-POLISH-ISOLATION-01): the bar is the column's host row in Atum's own
  // title band, in the window's theme, and the app's declared look is the rounded card below it, as every side panel's
  // card stands under the band. Beside other tabs the bar heads the app's own card.
  return chrome ? (
    <div className="app-panel-frame" data-app-panel-frame onKeyDown={onPanelKeyDown}>
      {bar}
      {card(body)}
    </div>
  ) : (
    card(
      <>
        {bar}
        {body}
      </>
    )
  )
}
