import './panel.css'

import { type KeyboardEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { AppCatalogAvatar } from '@/app/atum/app-catalog-presentation'
import { AtumAppView } from '@/app/atum/app-view'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuShortcut, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { NoticeBand } from '@/components/ui/error-state'
import { Tip } from '@/components/ui/tooltip'
import { VerifiedMark } from '@/components/verified-mark'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useI18n } from '@/i18n'
import { appSurfaceIcon } from '@/lib/atum-app-surface-icons'
import { ArrowsDiagonal, ArrowsDiagonalMinimize, Check, ChevronDown, ChevronLeft, ChevronRight, ExternalLink, MoreHorizontal, RefreshCw, X } from '@/lib/icons'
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
import { AppAboutScreen, AppAccountScreen, AppManageHome, AppPermissionsScreen, type ManageRouteRow, type ManageScreen, useAppManage, useManageFocus } from './manage-sections'
import { manageCopy, panelCopy } from './panel-copy'
import { resolveAppPanelLook } from './panel-look'
import type { AppBotRouteRequest } from './route-request'
import { appBotSetupMounted } from './setup-reach'

type Route = MatrixAppMenu['routes'][number]
type PagePurpose = 'page' | 'manage'
const OPENED_NOTICE_MS = 2_400

export interface AppPanelHostChrome {
  windowControls?: ReactNode
  focus?: { active: boolean; onChange(value: boolean): void }
  onClose(): void
}

export function AppBotPanel({
  app, botApiRoom, chrome, conversation, hidden, obstructed = false, onBackToChat, onRequestConsumed, request, snapshot
}: {
  app: AppDescriptor; botApiRoom: boolean; chrome?: AppPanelHostChrome; conversation?: AppPanelConversation
  hidden: boolean; obstructed?: boolean; onBackToChat(): void; onRequestConsumed?(serial: number): void
  request?: AppBotRouteRequest; snapshot: MatrixSnapshot
}) {
  const { locale } = useI18n()
  const copy = useAppCopy()
  const words = panelCopy[locale] ?? panelCopy.en
  const manageWords = manageCopy[locale] ?? manageCopy.en
  const bridge = window.atumMatrix.apps
  const systemDark = useMediaQuery('(prefers-color-scheme: dark)')
  const outerAppearance = matrixDisplayMode(snapshot.displayPreferences?.appearance.value, systemDark)
  const scope = JSON.stringify([snapshot.identity?.userId, snapshot.identity?.deviceId, snapshot.petScope, app.app_id, app.app_version_id, app.bot?.device_generation, botApiRoom])

  const [menuState, setMenuState] = useState<{ scope: string; value: MatrixAppMenu } | null>(null)
  const menu = menuState?.scope === scope ? menuState.value : null
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [page, setPage] = useState<{ routeId: string | null; revision: number; fresh: boolean; purpose: PagePurpose }>({ routeId: null, revision: 0, fresh: false, purpose: 'page' })
  const [startParam, setStartParam] = useState<string>()
  const [navigation, setNavigation] = useState<AppViewState | null>(null)
  const [loading, setLoading] = useState(false)
  const [openedInBrowser, setOpenedInBrowser] = useState(false)
  const [manageScreen, setManageScreen] = useState<ManageScreen | null>(null)
  const [recovering, setRecovering] = useState(false)
  const manageTitle = useRef<HTMLHeadingElement>(null), panelRoot = useRef<HTMLDivElement>(null)
  const defaultConsidered = useRef(false), holdsMenu = useRef(false), previousScope = useRef(scope)
  const recoveringNow = useRef(false), mounted = useRef(true)
  holdsMenu.current = menu !== null
  const selected = page.routeId

  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => {
    if (previousScope.current === scope) { return }
    previousScope.current = scope; defaultConsidered.current = false
    setFailed(false); setPage(p => ({ routeId: null, revision: p.revision, fresh: false, purpose: 'page' }))
    setStartParam(undefined); setNavigation(null)
  }, [scope])

  const botUnavailable = app.availability !== 'available' || app.bot?.state !== 'active' || !app.bot.device
  const ready = snapshot.state === 'ready' && snapshot.apps?.state === 'ready' && !botUnavailable
  const transientRefresh = !botUnavailable && (snapshot.state === 'connecting' || snapshot.state === 'offline' || (snapshot.state === 'ready' && snapshot.apps?.state === 'loading'))
  const menuHeldDuringRefresh = holdsMenu.current && transientRefresh
  const effectiveReady = ready || menuHeldDuringRefresh
  const recoverable = snapshot.state === 'ready' && app.bot?.state !== 'paused' && Boolean(bridge?.refresh)
  const recover = () => {
    if (recoveringNow.current || !bridge?.refresh) { return }
    recoveringNow.current = true; setRecovering(true)
    void bridge.refresh().catch(() => undefined).finally(() => { recoveringNow.current = false; if (mounted.current) { setRecovering(false) } })
  }

  const linked = !requiresPlatformConnection(app.link)
  const menuAllowed = linked || botApiRoom
  const name = app.bot?.display_name ?? appLocalizedCopy(app.name, locale, app.app)
  const subtitle = appLocalizedCopy(app.subtitle, locale)
  const setupMounted = appBotSetupMounted({ hasBot: Boolean(app.bot), botApiRoom, directIntake: app.intake_profile !== undefined })
  const manage = useAppManage({ app, bridge, hidden, locale, screen: manageScreen, setupMounted, snapshot })
  const handOffToChat = () => { manage.handOff(); onBackToChat() }
  useManageFocus(manageScreen, manageTitle, panelRoot)

  useEffect(() => {
    let live = true
    if (botUnavailable || !menuAllowed) {
      if (!transientRefresh) {
        setMenuState(null); setPage(p => ({ routeId: null, revision: p.revision, fresh: false, purpose: 'page' })); setStartParam(undefined)
      }
      return
    }
    if (hidden || !ready || !bridge) { return }
    if (!holdsMenu.current) { setFailed(false) }
    const timeout = window.setTimeout(() => { if (live && !holdsMenu.current) { live = false; setFailed(true) } }, 15_000)
    void bridge.menu(app.app_id).then(value => {
      if (!live) { return }
      window.clearTimeout(timeout)
      if (value.app.app_id !== app.app_id || value.app.app_version_id !== app.app_version_id) { setFailed(true); return }
      setFailed(false); setMenuState({ scope, value })
      const roleIds = appManageRouteIds(value.manage)
      setPage(p => p.routeId !== null && p.purpose !== 'manage' && roleIds.has(p.routeId) ? { ...p, purpose: 'manage' } : p)
    }, () => { if (live) { setFailed(true) } })
    return () => { live = false; window.clearTimeout(timeout) }
  }, [app.app_id, app.app_version_id, attempt, botUnavailable, bridge, hidden, menuAllowed, ready, scope, transientRefresh])

  useEffect(() => { if (hidden || !effectiveReady) { setNavigation(null) } }, [effectiveReady, hidden])
  useEffect(() => bridge?.onReturn(() => { if (!hidden) { onBackToChat() } }), [bridge, hidden, onBackToChat])

  const manageIds = useMemo(() => appManageRouteIds(menu?.manage), [menu?.manage])
  const routes = useMemo(() => {
    const declared: Route[] = menu?.pages
      ? menu.pages.flatMap(p => { const r = menu.routes.find(x => x.id === p.routeId); return r ? [{ ...r, icon: p.glyph }] : [] })
      : (menu?.routes ?? [])
    return declared.filter(r => r.id !== app.bot?.open_route_id && !manageIds.has(r.id))
  }, [app.bot?.open_route_id, manageIds, menu])
  const launchable = useMemo(() => menu ? [...new Map([...menu.routes, ...(menu.actions ?? [])].map(r => [r.id, r])).values()] : [], [menu])
  const currentRoute = launchable.find(r => r.id === selected)
  const managePurpose = currentRoute && page.purpose === 'manage' ? ('manage' as const) : undefined
  const look = resolveAppPanelLook(app, outerAppearance, { routeId: currentRoute?.id ?? null, workspaceLook: menu?.app.look })
  const menuTheme = !chrome && look.appearance ? `ak-${look.appearance} app-panel-menu` : undefined

  const choose = useCallback((id: string, purpose: PagePurpose = 'page') => {
    setManageScreen(null); setPage(p => ({ routeId: id, revision: p.revision + 1, fresh: false, purpose }))
    setNavigation(null); setStartParam(undefined)
  }, [])
  const goHome = () => {
    setManageScreen(null); setNavigation(null); setStartParam(undefined)
    setPage(p => ({ routeId: null, revision: p.revision, fresh: false, purpose: 'page' }))
  }
  const goBack = () => { if (navigation?.canGoBack && !navigation.atRouteRoot) { void bridge?.view.back?.(navigation.viewId) } else { goHome() } }
  const goForward = () => { if (navigation?.canGoForward) { void bridge?.view.forward?.(navigation.viewId) } }
  const reload = () => {
    if (navigation?.status === 'ready') { void bridge?.view.reload(navigation.viewId) }
    else { setNavigation(null); setPage(p => ({ ...p, revision: p.revision + 1, fresh: true })) }
  }

  const matched = navigation?.matchedRouteId
  const externalBlocked = Boolean(managePurpose) || (typeof matched === 'string' && manageIds.has(matched))
  const openInBrowser = () => {
    if (!navigation || !bridge?.view.external || externalBlocked) { return }
    void bridge.view.external(navigation.viewId).then(r => { if (!('error' in r)) { setOpenedInBrowser(true) } }, () => undefined)
  }
  useEffect(() => {
    if (!openedInBrowser) { return }
    const t = window.setTimeout(() => setOpenedInBrowser(false), OPENED_NOTICE_MS)
    return () => window.clearTimeout(t)
  }, [openedInBrowser])

  const activeId = matched && (matched === selected || routes.some(r => r.id === matched)) ? matched : selected
  const shownRoute = launchable.find(r => r.id === activeId) ?? currentRoute
  const onNavigation = (s: AppViewState) => setNavigation(p => (p?.viewId === s.viewId ? { ...p, ...s } : s))

  useEffect(() => {
    if (app.bot?.state === 'unavailable') { defaultConsidered.current = true }
    if (!menu || defaultConsidered.current) { return }
    defaultConsidered.current = true
    const target = menu.defaultPage
    if (!target || selected !== null || manageScreen !== null || request?.appId === app.app_id || !ready || !linked || !routes.some(r => r.id === target)) { return }
    choose(target)
  }, [app.app_id, app.bot?.state, choose, linked, manageScreen, menu, ready, request?.appId, routes, selected])

  useEffect(() => {
    if (!menu || !request || request.appId !== app.app_id || !ready || !menuAllowed || !launchable.some(r => r.id === request.routeId)) { return }
    setNavigation(null); setManageScreen(null); setStartParam(request.startParam)
    setPage(p => ({ routeId: request.routeId, revision: p.revision + 1, fresh: false, purpose: appManageRouteIds(menu.manage).has(request.routeId) ? 'manage' : 'page' }))
    onRequestConsumed?.(request.serial)
  }, [app.app_id, launchable, menu, menuAllowed, onRequestConsumed, ready, request])

  const routeLabel = (r: Route) => appLocalizedCopy(r.label, locale, r.id)
  const onPanelKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || isEditableTarget(e.target)) { return }
    if (/^[1-9]$/.test(e.key)) {
      const route = routes[Number(e.key) - 1]
      if (route && !(e.target instanceof Element && e.target.closest('[role="dialog"],[role="alertdialog"],[role="menu"]'))) { e.preventDefault(); choose(route.id) }
    } else if (e.key.toLowerCase() === 'r' && currentRoute) { e.preventDefault(); reload() }
  }

  const onManageScreen = Boolean(manageScreen && !(bridge && currentRoute))
  const manageScreenTitle = manageScreen === 'account' ? manageWords.account.title : manageScreen === 'about' ? manageWords.about.title : manageWords.settings.permissionsTitle
  const roleRow = (id: string | undefined): ManageRouteRow | undefined => {
    const r = id ? menu?.routes.find(c => c.id === id) : undefined
    return r ? { route: r, gated: r.session === 'required' && !linked && !botApiRoom, onOpen: () => choose(r.id, 'manage') } : undefined
  }
  const roles = menu?.manage ? { account: roleRow(menu.manage.accountRouteId), settings: roleRow(menu.manage.settingsRouteId) } : undefined
  const openLink = window.atumMatrix?.openLink ? (url: string) => window.atumMatrix.openLink(url) : undefined

  const bar = (chrome || (bridge && currentRoute) || onManageScreen) ? (
    <header className={cn('app-panel-bar', chrome && 'app-panel-bar--host')} data-app-panel-bar data-app-panel-host-bar={chrome ? '' : undefined}>
      {chrome?.windowControls}
      {bridge && currentRoute ? (
        <>
          <Tip label={words.back}><button aria-label={words.back} className="ak-iconbtn ak-iconbtn--sm" onClick={goBack} type="button"><ChevronLeft aria-hidden className="ak-icon" /></button></Tip>
          {navigation?.canGoForward && bridge.view.forward && (
            <Tip label={words.forward}><button aria-label={words.forward} className="ak-iconbtn ak-iconbtn--sm" data-app-panel-forward onClick={goForward} type="button"><ChevronRight aria-hidden className="ak-icon" /></button></Tip>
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
                      <DropdownMenuItem data-app-panel-switch-item={route.id} disabled={route.session === 'required' && !linked && !botApiRoom} key={route.id} onSelect={() => choose(route.id)}>
                        <Icon aria-hidden /><span className="min-w-0 flex-1 truncate">{routeLabel(route)}</span>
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
          <Tip label={words.back}><button aria-label={words.back} className="ak-iconbtn ak-iconbtn--sm" data-app-panel-manage-back onClick={goHome} type="button"><ChevronLeft aria-hidden className="ak-icon" /></button></Tip>
          <h2 className="app-panel-title" data-app-panel-manage-title ref={manageTitle} tabIndex={-1}>
            <span className="app-panel-switch"><AppCatalogAvatar app={app} className="size-5 text-[0.5625rem]" locale={locale} tile /><span className="truncate">{manageScreenTitle}</span></span>
          </h2>
        </>
      ) : null}
      <span aria-hidden className="app-panel-bar-spacer" />
      {openedInBrowser && <span className="app-panel-bar-note" data-app-panel-opened role="status"><Check aria-hidden className="ak-icon" />{words.openedInBrowser}</span>}
      {chrome?.focus && (
        <Tip label={chrome.focus.active ? words.unfocus : words.focus}>
          <button aria-label={chrome.focus.active ? words.unfocus : words.focus} aria-pressed={chrome.focus.active}
            className="ak-iconbtn ak-iconbtn--sm" data-app-panel-focus onClick={() => chrome.focus?.onChange(!chrome.focus.active)} type="button">
            {chrome.focus.active ? <ArrowsDiagonalMinimize aria-hidden className="ak-icon" /> : <ArrowsDiagonal aria-hidden className="ak-icon" />}
          </button>
        </Tip>
      )}
      {bridge && currentRoute && (
        <DropdownMenu modal={false}>
          <Tip label={words.more}><DropdownMenuTrigger asChild><button aria-label={words.more} className="ak-iconbtn ak-iconbtn--sm" data-app-panel-more type="button"><MoreHorizontal aria-hidden className="ak-icon" /></button></DropdownMenuTrigger></Tip>
          <DropdownMenuContent align="end" className={cn('min-w-44', menuTheme)}>
            <DropdownMenuItem data-app-panel-reload onSelect={reload}><RefreshCw aria-hidden /><span className="flex-1">{words.reload}</span><DropdownMenuShortcut>{formatCombo('mod+r')}</DropdownMenuShortcut></DropdownMenuItem>
            {!externalBlocked && (
              <DropdownMenuItem data-app-panel-external disabled={!navigation || !bridge.view.external} onSelect={openInBrowser}>
                <ExternalLink aria-hidden /><span className="flex-1">{words.openInBrowser}</span>
              </DropdownMenuItem>
            )}
            {routes.length > 1 && <DropdownMenuItem data-app-panel-pages onSelect={goHome}><ChevronLeft aria-hidden /><span className="flex-1">{words.pages}</span></DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {chrome && <Tip label={words.close}><button aria-label={words.close} className="ak-iconbtn ak-iconbtn--sm" data-app-panel-close onClick={chrome.onClose} type="button"><X aria-hidden className="ak-icon" /></button></Tip>}
      {loading && bridge && currentRoute && <span aria-hidden className="app-panel-progress app-panel-hairline" />}
    </header>
  ) : null

  const card = (content: ReactNode) => (
    <section aria-label={name} className={cn('app-panel', look.appearance ? `ak-${look.appearance}` : look.ground && (look.tone === 'dark' ? 'ak-dark' : 'ak-light'))}
      data-app-bot-panel={app.app} data-app-panel-accent={look.accent ? true : undefined} data-app-panel-appearance={look.appearance}
      data-app-panel-appearance-source={look.appearanceSource} data-app-panel-backing={look.backing ? '' : undefined}
      data-atum-look={look.ground ? 'pack' : undefined} data-atum-look-tone={look.tone} onKeyDown={chrome ? undefined : onPanelKeyDown} style={look.style}>
      {content}
    </section>
  )

  const body = (
    <>
      {bridge && currentRoute ? (
        <>
          {!effectiveReady && <NoticeBand className="m-(--ak-s3)" role="status" tone="notice">{copy.unavailable}</NoticeBand>}
          {!hidden && effectiveReady && (
            <div className={cn('app-panel-view', look.pageTone && `ak-${look.pageTone}`)} data-app-panel-host-ground={look.hostGround ? '' : undefined} data-app-panel-view>
              <AtumAppView app={app.app} background={look.pageBase} bridge={bridge.view} fresh={page.fresh} hidden={false}
                key={`${app.app}:${app.app_version_id}`} linkRecovery={managePurpose ? { label: words.linkLabel, message: manageWords.routeNeedsConnection(name) } : app.link.mode === 'none' ? { label: words.linkLabel, message: words.linkMessage(name) } : undefined} navigationRevision={page.revision}
                obstructed={obstructed} onConnect={onBackToChat} onLoadingChange={setLoading} onNavigation={onNavigation}
                panelPresentation={managePurpose
                  ? { failed: manageWords.rowUnavailable, failedRetry: manageWords.account.retry, offline: words.offline, slow: words.slow, retry: words.retry }
                  : { failed: words.failed, offline: words.offline, slow: words.slow, retry: words.retry }} purpose={managePurpose}
                routeId={currentRoute.id}
                startParam={startParam} />
            </div>
          )}
        </>
      ) : manageScreen === 'account' ? (
        <AppAccountScreen app={app} appName={name} manage={manage} onHandOff={handOffToChat} words={manageWords} />
      ) : manageScreen === 'permissions' ? (
        <AppPermissionsScreen appName={name} launchV2={menu?.launchV2} manage={manage} onHandOff={handOffToChat} words={manageWords} />
      ) : manageScreen === 'about' ? (
        <AppAboutScreen app={app} locale={locale} openLink={openLink} words={manageWords} />
      ) : (
        <div className="app-panel-home" ref={panelRoot}>
          <header className="app-panel-identity" data-app-panel-identity>
            <span className="ak-appicon-frame app-panel-avatar"><AppCatalogAvatar app={app} className="size-18 text-[1.75rem]" locale={locale} tile /></span>
            <div className="app-panel-name">
              <h2 className="app-panel-name-text" data-app-catalog-name>{name}</h2>
              <VerifiedMark size="md" subject="app" tier={appVerificationTier(app)} />
            </div>
            {subtitle && <p className="app-panel-subtitle">{subtitle}</p>}
          </header>
          <section aria-label={words.openIn(name)} className="app-panel-pages" data-app-panel-pages>
            {!menuAllowed && !menuHeldDuringRefresh ? (
              <button className="ak-btn ak-btn--lg ak-btn--primary app-panel-primary" data-app-panel-connect onClick={onBackToChat} type="button">{copy.connect}</button>
            ) : !effectiveReady || (!menu && failed) ? (
              <NoticeBand role="status" tone="notice">
                {copy.unavailable}
                {ready ? (
                  <Button onClick={() => setAttempt(v => v + 1)} size="sm" variant="text">{copy.retry}</Button>
                ) : recoverable && (
                  <Button data-app-panel-recover disabled={recovering || snapshot.apps?.state === 'loading'} onClick={recover} size="sm" variant="text">{copy.retry}</Button>
                )}
              </NoticeBand>
            ) : !menu ? (
              <div aria-busy className="app-panel-list" data-app-panel-loading>
                <span className="sr-only" role="status">{copy.loading}</span>
                {[0, 1, 2, 3].map(i => <span aria-hidden className="app-panel-page app-panel-page--placeholder" key={i}><span className="ak-skeleton app-panel-page-skeleton" /></span>)}
              </div>
            ) : routes.length === 0 ? (
              <p className="app-panel-empty">{words.noScreens}</p>
            ) : (
              <ul className="app-panel-list" data-app-bot-functions data-app-panel-list role="list">
                {routes.map((route, index) => {
                  const Icon = appSurfaceIcon(route.icon), shortcut = index < 9 ? index + 1 : null
                  return (
                    <li key={route.id}>
                      <button aria-keyshortcuts={shortcut ? `${IS_MAC ? 'Meta' : 'Control'}+${shortcut}` : undefined}
                        className="app-panel-page" data-app-panel-page-route={route.id}
                        disabled={route.session === 'required' && !linked && !botApiRoom} onClick={() => choose(route.id)} type="button">
                        <Icon aria-hidden className="ak-icon app-panel-page-glyph" />
                        <span className="app-panel-page-label">{routeLabel(route)}</span>
                        {shortcut && <kbd aria-hidden className="app-panel-page-shortcut" data-app-panel-shortcut>{formatCombo(`mod+${shortcut}`)}</kbd>}
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
          <AppManageHome about={appAboutShown(app, locale)} appName={name}
            conversation={conversation ? <AppConversationSection conversation={conversation} snapshot={snapshot} words={manageWords} /> : undefined}
            manage={manage} onOpen={setManageScreen} roles={roles} words={manageWords} />
        </div>
      )}
    </>
  )

  return chrome ? <div className="app-panel-frame" data-app-panel-frame onKeyDown={onPanelKeyDown}>{bar}{card(body)}</div> : card(<>{bar}{body}</>)
}
